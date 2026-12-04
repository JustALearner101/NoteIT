import fs from 'fs'
import os from 'os'
import path from 'path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { closeDb, getDb, initDatabase } from '../db/client'
import {
  listArtifactRows,
  listRules,
  upsertProject,
  upsertRule
} from '../db/repository/workbench.repository'
import { readArtifactContent, saveArtifact } from './artifact.service'
import {
  exportProjectToDirectory,
  importProjectFromDirectory,
  linkProjectFolder,
  setProjectTrust
} from './project-bundle.service'

let tempDir: string

beforeAll(() => {
  tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'noteit-bundle-'))
  initDatabase(tempDir)
})

afterAll(() => {
  closeDb()
  fs.rmSync(tempDir, { recursive: true, force: true })
})

describe('ProjectBundleService', () => {
  it('exports and imports a portable project with rules, inline & large binary artifacts, and defaults isTrusted=false', () => {
    const now = Date.now()
    const proj = upsertProject({
      id: 'proj-mig-1',
      name: 'Oracle to PG Procurement',
      description: 'Schema + rules bundle',
      workbenchId: 'database.migration',
      notebookId: null,
      linkedFolderPath: null,
      isTrusted: true,
      config: { targetEngine: 'postgres', secretKeyRef: 'secret.should.not.leak' },
      createdAt: now,
      updatedAt: now
    })

    upsertRule({
      id: 'rule-1',
      workbenchId: 'database.migration',
      projectId: proj.id,
      name: 'NUMBER to NUMERIC',
      ruleType: 'datatype',
      sourcePattern: 'NUMBER(10,2)',
      targetPattern: 'NUMERIC(10,2)',
      configuration: {},
      enabled: true,
      createdAt: now,
      updatedAt: now
    })

    const inlineArt = saveArtifact({
      projectId: proj.id,
      workbenchId: 'database.migration',
      type: 'database.query',
      name: 'source.sql',
      contentType: 'application/sql',
      content: 'SELECT SYSDATE FROM DUAL;'
    })

    const bigPayload = Buffer.alloc(75_000, 0x55)
    const binaryArt = saveArtifact({
      projectId: proj.id,
      workbenchId: 'database.migration',
      type: 'database.migration',
      name: 'compiled.bin',
      contentType: 'application/octet-stream',
      extension: 'bin',
      content: bigPayload
    })

    const exportDir = path.join(tempDir, 'exported-bundle')
    const exported = exportProjectToDirectory(proj.id, exportDir)
    expect(exported.artifactCount).toBe(2)
    expect(fs.existsSync(exported.manifestPath)).toBe(true)

    const rawManifest = fs.readFileSync(exported.manifestPath, 'utf8')
    expect(rawManifest).not.toContain('secret.should.not.leak')

    // Wipe workbench tables cleanly before importing
    getDb().exec('DELETE FROM workbench_rules; DELETE FROM workbench_artifacts; DELETE FROM workbench_projects;')

    const imported = importProjectFromDirectory(exportDir)
    expect(imported.name).toBe('Oracle to PG Procurement')
    expect(imported.isTrusted).toBe(false)

    const rules = listRules('database.migration', imported.id)
    expect(rules).toHaveLength(1)
    expect(rules[0].sourcePattern).toBe('NUMBER(10,2)')

    const importedArtifacts = listArtifactRows({ projectId: imported.id })
    expect(importedArtifacts).toHaveLength(2)

    const restoredInline = importedArtifacts.find((a) => a.name === inlineArt.name)!
    expect(readArtifactContent(restoredInline.id).text).toBe('SELECT SYSDATE FROM DUAL;')

    const restoredBig = importedArtifacts.find((a) => a.name === binaryArt.name)!
    expect(readArtifactContent(restoredBig.id).buffer.equals(bigPayload)).toBe(true)
  })

  it('rejects zip-slip traversal or absolute relativePath in noteit-project.json without writing to SQLite', () => {
    const evilDir = path.join(tempDir, 'evil-bundle')
    fs.mkdirSync(path.join(evilDir, 'artifacts'), { recursive: true })
    fs.writeFileSync(
      path.join(evilDir, 'noteit-project.json'),
      JSON.stringify({
        schemaVersion: 1,
        project: {
          name: 'Evil Bundle',
          description: '',
          workbenchId: 'code.workbench',
          config: {}
        },
        rules: [],
        artifacts: [
          {
            type: 'code.source',
            name: 'evil.sql',
            description: '',
            contentType: 'application/sql',
            plainText: 'evil',
            metadata: {},
            relativePath: '../../evil.sql'
          }
        ]
      }),
      'utf8'
    )

    const beforeCount = (
      getDb().prepare('SELECT COUNT(*) AS cnt FROM workbench_projects').get() as { cnt: number }
    ).cnt

    expect(() => importProjectFromDirectory(evilDir)).toThrow(/Invalid bundle artifact path/)

    const evilAbsDir = path.join(tempDir, 'evil-abs-bundle')
    fs.mkdirSync(evilAbsDir, { recursive: true })
    fs.writeFileSync(
      path.join(evilAbsDir, 'noteit-project.json'),
      JSON.stringify({
        schemaVersion: 1,
        project: {
          name: 'Evil Abs',
          description: '',
          workbenchId: 'code.workbench',
          config: {}
        },
        rules: [],
        artifacts: [
          {
            type: 'code.source',
            name: 'win.ini',
            description: '',
            contentType: 'text/plain',
            plainText: 'evil',
            metadata: {},
            relativePath: 'C:\\Windows\\win.ini'
          }
        ]
      }),
      'utf8'
    )

    expect(() => importProjectFromDirectory(evilAbsDir)).toThrow(/Invalid bundle artifact path/)

    const afterCount = (
      getDb().prepare('SELECT COUNT(*) AS cnt FROM workbench_projects').get() as { cnt: number }
    ).cnt
    expect(afterCount).toBe(beforeCount)
  })

  it('persists setProjectTrust and linkProjectFolder updates', () => {
    const now = Date.now()
    const proj = upsertProject({
      id: 'proj-trust-test',
      name: 'Trust Test',
      description: '',
      workbenchId: 'code.workbench',
      notebookId: null,
      linkedFolderPath: null,
      isTrusted: false,
      config: {},
      createdAt: now,
      updatedAt: now
    })

    const trusted = setProjectTrust(proj.id, true)
    expect(trusted.isTrusted).toBe(true)

    const linkedDir = path.join(tempDir, 'linked-git-repo')
    fs.mkdirSync(linkedDir, { recursive: true })
    const linked = linkProjectFolder(proj.id, linkedDir)
    expect(linked.linkedFolderPath).toBe(path.resolve(linkedDir))

    const unlinked = linkProjectFolder(proj.id, null)
    expect(unlinked.linkedFolderPath).toBeNull()
  })
})
