import crypto from 'crypto'
import fs from 'fs'
import path from 'path'
import { z } from 'zod'
import {
  getProject,
  listArtifactRows,
  listRules,
  upsertProject,
  upsertRule
} from '../db/repository/workbench.repository'
import { ArtifactTypeSchema } from '@shared/workbench-registry'
import { readArtifactContent, saveArtifact } from './artifact.service'
import type { WorkbenchProject } from '@shared/types/workbench'

const BundleArtifactEntrySchema = z.object({
  type: ArtifactTypeSchema,
  name: z.string().min(1),
  description: z.string().default(''),
  contentType: z.string().min(1),
  plainText: z.string().default(''),
  metadata: z.record(z.string(), z.unknown()).default({}),
  relativePath: z.string().min(1)
})

const BundleRuleEntrySchema = z.object({
  name: z.string().min(1),
  ruleType: z.string().min(1),
  sourcePattern: z.string(),
  targetPattern: z.string(),
  configuration: z.record(z.string(), z.unknown()).default({}),
  enabled: z.boolean().default(true)
})

const ProjectBundleManifestSchema = z.object({
  schemaVersion: z.literal(1),
  project: z.object({
    name: z.string().min(1),
    description: z.string().default(''),
    workbenchId: z.string().min(1),
    config: z.record(z.string(), z.unknown()).default({})
  }),
  rules: z.array(BundleRuleEntrySchema).default([]),
  artifacts: z.array(BundleArtifactEntrySchema).default([])
})

function sanitizeExportObject(obj: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {}
  for (const [k, v] of Object.entries(obj)) {
    const lower = k.toLowerCase()
    if (lower === 'secretkeyref' || lower.includes('secret') || lower.includes('password')) {
      continue
    }
    if (v && typeof v === 'object' && !Array.isArray(v)) {
      out[k] = sanitizeExportObject(v as Record<string, unknown>)
    } else {
      out[k] = v
    }
  }
  return out
}

function safeArtifactFileName(name: string, index: number): string {
  const cleaned = name.replace(/[^a-zA-Z0-9._-]/g, '_').replace(/^\.+/, '')
  const fallback = cleaned || `artifact-${index}`
  return `${String(index).padStart(3, '0')}-${fallback.slice(0, 64)}`
}

function resolveSafeBundleArtifactPath(sourceDir: string, relativePath: string): string {
  if (
    !relativePath ||
    path.isAbsolute(relativePath) ||
    /^[a-zA-Z]:/.test(relativePath) ||
    relativePath.startsWith('/') ||
    relativePath.startsWith('\\')
  ) {
    throw new Error(`Invalid bundle artifact path: ${relativePath}`)
  }

  const rootReal = fs.realpathSync(path.resolve(sourceDir))
  const candidate = path.resolve(rootReal, relativePath)
  if (!candidate.startsWith(rootReal + path.sep)) {
    throw new Error(`Invalid bundle artifact path: ${relativePath}`)
  }
  if (!fs.existsSync(candidate)) {
    throw new Error(`Missing bundle artifact file: ${relativePath}`)
  }
  const stat = fs.lstatSync(candidate)
  if (stat.isSymbolicLink()) {
    const targetReal = fs.realpathSync(candidate)
    if (!targetReal.startsWith(rootReal + path.sep)) {
      throw new Error(`Invalid bundle artifact path: ${relativePath}`)
    }
  }
  return candidate
}

export function exportProjectToDirectory(
  projectId: string,
  targetDir: string
): { manifestPath: string; artifactCount: number } {
  const project = getProject(projectId)
  if (!project) {
    throw new Error(`Project not found: ${projectId}`)
  }

  const resolvedTarget = path.resolve(targetDir)
  const artifactsDir = path.join(resolvedTarget, 'artifacts')
  fs.mkdirSync(artifactsDir, { recursive: true })

  const artifacts = listArtifactRows({ projectId, limit: 1000 })
  const rules = listRules(project.workbenchId, projectId)

  const artifactEntries = artifacts.map((art, index) => {
    const fileName = safeArtifactFileName(art.name, index + 1)
    const relPath = path.posix.join('artifacts', fileName)
    const { buffer } = readArtifactContent(art.id)
    fs.writeFileSync(path.join(artifactsDir, fileName), buffer)

    return {
      type: art.type,
      name: art.name,
      description: art.description,
      contentType: art.contentType,
      plainText: art.plainText,
      metadata: sanitizeExportObject(art.metadata),
      relativePath: relPath
    }
  })

  const manifest = {
    schemaVersion: 1 as const,
    project: {
      name: project.name,
      description: project.description,
      workbenchId: project.workbenchId,
      config: sanitizeExportObject(project.config)
    },
    rules: rules.map((r) => ({
      name: r.name,
      ruleType: r.ruleType,
      sourcePattern: r.sourcePattern,
      targetPattern: r.targetPattern,
      configuration: sanitizeExportObject(r.configuration),
      enabled: r.enabled
    })),
    artifacts: artifactEntries
  }

  const manifestPath = path.join(resolvedTarget, 'noteit-project.json')
  fs.writeFileSync(manifestPath, JSON.stringify(manifest, null, 2), 'utf8')
  fs.writeFileSync(
    path.join(resolvedTarget, 'rules.json'),
    JSON.stringify(manifest.rules, null, 2),
    'utf8'
  )

  return { manifestPath, artifactCount: artifactEntries.length }
}

export function importProjectFromDirectory(sourceDir: string): WorkbenchProject {
  const resolvedSource = path.resolve(sourceDir)
  const manifestPath = path.join(resolvedSource, 'noteit-project.json')
  if (!fs.existsSync(manifestPath)) {
    throw new Error(`Bundle manifest not found: ${manifestPath}`)
  }

  const raw = JSON.parse(fs.readFileSync(manifestPath, 'utf8'))
  const parsed = ProjectBundleManifestSchema.parse(raw)

  // Validate all artifact paths BEFORE writing anything to SQLite
  const resolvedArtifacts = parsed.artifacts.map((entry) => ({
    entry,
    filePath: resolveSafeBundleArtifactPath(resolvedSource, entry.relativePath)
  }))

  const now = Date.now()
  const project = upsertProject({
    id: crypto.randomUUID(),
    name: parsed.project.name,
    description: parsed.project.description,
    workbenchId: parsed.project.workbenchId,
    notebookId: null,
    linkedFolderPath: null,
    isTrusted: false,
    config: parsed.project.config,
    createdAt: now,
    updatedAt: now
  })

  for (const rule of parsed.rules) {
    upsertRule({
      id: crypto.randomUUID(),
      workbenchId: project.workbenchId,
      projectId: project.id,
      name: rule.name,
      ruleType: rule.ruleType,
      sourcePattern: rule.sourcePattern,
      targetPattern: rule.targetPattern,
      configuration: rule.configuration,
      enabled: rule.enabled,
      createdAt: now,
      updatedAt: now
    })
  }

  for (const { entry, filePath } of resolvedArtifacts) {
    const rawBuffer = fs.readFileSync(filePath)
    const isText =
      entry.contentType.startsWith('text/') ||
      entry.contentType.includes('json') ||
      entry.contentType.includes('sql') ||
      entry.contentType.includes('yaml') ||
      entry.contentType.includes('xml') ||
      entry.contentType.includes('svg') ||
      entry.contentType.includes('csv')
    saveArtifact({
      projectId: project.id,
      workbenchId: project.workbenchId,
      type: entry.type,
      name: entry.name,
      description: entry.description,
      contentType: entry.contentType,
      content: isText ? rawBuffer.toString('utf8') : rawBuffer,
      plainTextSummary: entry.plainText,
      metadata: entry.metadata
    })
  }

  return project
}

export function setProjectTrust(projectId: string, isTrusted: boolean): WorkbenchProject {
  const existing = getProject(projectId)
  if (!existing) {
    throw new Error(`Project not found: ${projectId}`)
  }
  return upsertProject({
    ...existing,
    isTrusted,
    updatedAt: Date.now()
  })
}

export function linkProjectFolder(
  projectId: string,
  folderPath: string | null
): WorkbenchProject {
  const existing = getProject(projectId)
  if (!existing) {
    throw new Error(`Project not found: ${projectId}`)
  }

  let resolved: string | null = null
  if (folderPath !== null) {
    resolved = path.resolve(folderPath)
    if (!fs.existsSync(resolved) || !fs.statSync(resolved).isDirectory()) {
      throw new Error(`Linked folder does not exist: ${resolved}`)
    }
  }

  return upsertProject({
    ...existing,
    linkedFolderPath: resolved,
    updatedAt: Date.now()
  })
}
