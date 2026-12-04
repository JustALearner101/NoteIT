import crypto from 'crypto'
import fs from 'fs'
import path from 'path'
import {
  deleteArtifactRow,
  getArtifactRow,
  insertOrUpdateArtifactRow
} from '../db/repository/workbench.repository'
import { getAssetFilePath, importAsset } from './asset.service'
import type { ArtifactType, WorkbenchArtifact } from '@shared/types/workbench'

export const INLINE_ARTIFACT_MAX_BYTES = 64 * 1024

function inferExtension(contentType: string, name: string, explicitExt?: string): string {
  if (explicitExt && /^[a-z0-9]{1,10}$/i.test(explicitExt.replace(/^\./, ''))) {
    return explicitExt.replace(/^\./, '').toLowerCase()
  }
  const fromName = path.extname(name).replace(/^\./, '').toLowerCase()
  if (fromName && /^[a-z0-9]{1,10}$/.test(fromName)) return fromName
  if (contentType.includes('json')) return 'json'
  if (contentType.includes('sql')) return 'sql'
  if (contentType.includes('csv')) return 'csv'
  if (contentType.includes('svg')) return 'svg'
  if (contentType.includes('markdown')) return 'md'
  if (contentType.includes('yaml')) return 'yaml'
  if (contentType.startsWith('text/')) return 'txt'
  return 'bin'
}

function buildPlainTextSummary(
  name: string,
  description: string,
  content: string | Buffer,
  explicitSummary?: string
): string {
  if (explicitSummary !== undefined) return explicitSummary.slice(0, 8192)
  if (typeof content === 'string') {
    return `${name}\n${description}\n${content.slice(0, 4096)}`.trim()
  }
  return `${name}\n${description}`.trim()
}

export function saveArtifact(input: {
  id?: string
  projectId?: string | null
  workbenchId: string
  type: ArtifactType
  name: string
  description?: string
  contentType: string
  content: string | Buffer
  extension?: string
  plainTextSummary?: string
  metadata?: Record<string, unknown>
}): WorkbenchArtifact {
  const existing = input.id ? getArtifactRow(input.id) : null
  const id = input.id ?? crypto.randomUUID()
  const now = Date.now()
  const description = input.description ?? ''

  const isString = typeof input.content === 'string'
  const buffer = isString
    ? Buffer.from(input.content as string, 'utf8')
    : (input.content as Buffer)

  let assetId: string | null = null
  let inlineContent: string | null = null

  if ((isString && buffer.length <= INLINE_ARTIFACT_MAX_BYTES) || buffer.length === 0) {
    inlineContent = isString ? (input.content as string) : ''
  } else {
    const ext = inferExtension(input.contentType, input.name, input.extension)
    const baseName = input.name.replace(/[^a-zA-Z0-9._-]/g, '_').slice(0, 48) || 'artifact'
    const fileName = baseName.endsWith(`.${ext}`) ? baseName : `${baseName}.${ext}`
    const asset = importAsset({ data: buffer, name: fileName })
    assetId = asset.id
  }

  const record: WorkbenchArtifact = {
    id,
    projectId: input.projectId ?? existing?.projectId ?? null,
    workbenchId: input.workbenchId,
    type: input.type,
    name: input.name,
    description,
    contentType: input.contentType,
    assetId,
    inlineContent,
    plainText: buildPlainTextSummary(input.name, description, input.content, input.plainTextSummary),
    metadata: input.metadata ?? {},
    createdAt: existing?.createdAt ?? now,
    updatedAt: now
  }

  return insertOrUpdateArtifactRow(record)
}

export function readArtifactContent(artifactId: string): {
  artifact: WorkbenchArtifact
  buffer: Buffer
  text: string | null
} {
  const artifact = getArtifactRow(artifactId)
  if (!artifact) {
    throw new Error(`Artifact not found: ${artifactId}`)
  }

  let buffer: Buffer
  if (artifact.inlineContent !== null) {
    buffer = Buffer.from(artifact.inlineContent, 'utf8')
  } else if (artifact.assetId) {
    const filePath = getAssetFilePath(artifact.assetId)
    if (!filePath) {
      throw new Error(`Backing asset missing for artifact ${artifactId}: ${artifact.assetId}`)
    }
    buffer = fs.readFileSync(filePath)
  } else {
    buffer = Buffer.alloc(0)
  }

  const isTextLike =
    artifact.inlineContent !== null ||
    artifact.contentType.startsWith('text/') ||
    artifact.contentType.includes('json') ||
    artifact.contentType.includes('sql') ||
    artifact.contentType.includes('xml') ||
    artifact.contentType.includes('yaml') ||
    artifact.contentType.includes('svg') ||
    artifact.contentType.includes('csv') ||
    artifact.contentType.includes('javascript') ||
    artifact.contentType.includes('typescript')

  return {
    artifact,
    buffer,
    text: isTextLike ? buffer.toString('utf8') : null
  }
}

export function exportArtifactToFile(
  artifactId: string,
  targetPath: string
): { filePath: string; bytesWritten: number } {
  const { buffer } = readArtifactContent(artifactId)
  const resolved = path.resolve(targetPath)
  fs.mkdirSync(path.dirname(resolved), { recursive: true })
  fs.writeFileSync(resolved, buffer)
  return { filePath: resolved, bytesWritten: buffer.length }
}

export function deleteArtifact(artifactId: string): { ok: true } {
  deleteArtifactRow(artifactId)
  return { ok: true }
}
