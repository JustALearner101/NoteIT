import fs from 'fs'
import path from 'path'
import type { DatabaseSync } from 'node:sqlite'
import { formatLocalTimestamp } from '@shared/date'

export const V3_SCHEMA_USER_VERSION = 300

function hasExistingUserRows(db: DatabaseSync): boolean {
  const tables = db
    .prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name IN ('notebooks', 'pages')")
    .all() as Array<{ name: string }>

  for (const table of tables) {
    const row = db.prepare(`SELECT COUNT(*) AS cnt FROM ${table.name}`).get() as { cnt: number }
    if (row.cnt > 0) return true
  }
  return false
}

export function applyV3Migration(
  db: DatabaseSync,
  dbFilePath: string
): { migrated: boolean; backupPath: string | null } {
  const versionRow = db.prepare('PRAGMA user_version').get() as { user_version: number }
  if (versionRow.user_version >= V3_SCHEMA_USER_VERSION) {
    return { migrated: false, backupPath: null }
  }

  let backupPath: string | null = null
  if (dbFilePath && dbFilePath !== ':memory:' && hasExistingUserRows(db)) {
    const backupsDir = path.join(path.dirname(dbFilePath), 'backups')
    fs.mkdirSync(backupsDir, { recursive: true })
    let candidate = path.join(backupsDir, `noteit-pre-v3-${formatLocalTimestamp()}.db`)
    let counter = 1
    while (fs.existsSync(candidate)) {
      candidate = path.join(backupsDir, `noteit-pre-v3-${formatLocalTimestamp()}-${counter++}.db`)
    }
    const escapedPath = candidate.replace(/'/g, "''")
    db.exec(`VACUUM INTO '${escapedPath}'`)
    backupPath = candidate
  }

  db.exec('BEGIN IMMEDIATE')
  try {
    db.exec(`
      CREATE TABLE IF NOT EXISTS workbench_projects (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        description TEXT NOT NULL DEFAULT '',
        workbench_id TEXT NOT NULL,
        notebook_id TEXT DEFAULT NULL,
        linked_folder_path TEXT DEFAULT NULL,
        is_trusted INTEGER NOT NULL DEFAULT 0,
        config_json TEXT NOT NULL DEFAULT '{}',
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL
      );

      CREATE INDEX IF NOT EXISTS idx_wb_projects_workbench
        ON workbench_projects (workbench_id, updated_at DESC);

      CREATE TABLE IF NOT EXISTS workbench_sessions (
        id TEXT PRIMARY KEY,
        project_id TEXT DEFAULT NULL REFERENCES workbench_projects(id) ON DELETE CASCADE,
        workbench_id TEXT NOT NULL,
        title TEXT NOT NULL,
        session_state_json TEXT NOT NULL DEFAULT '{}',
        opened_at INTEGER NOT NULL,
        last_active_at INTEGER NOT NULL
      );

      CREATE INDEX IF NOT EXISTS idx_wb_sessions_workbench
        ON workbench_sessions (workbench_id, last_active_at DESC);

      CREATE TABLE IF NOT EXISTS workbench_artifacts (
        id TEXT PRIMARY KEY,
        project_id TEXT DEFAULT NULL REFERENCES workbench_projects(id) ON DELETE CASCADE,
        workbench_id TEXT NOT NULL,
        type TEXT NOT NULL,
        name TEXT NOT NULL,
        description TEXT NOT NULL DEFAULT '',
        content_type TEXT NOT NULL,
        asset_id TEXT DEFAULT NULL,
        inline_content TEXT DEFAULT NULL,
        plain_text TEXT NOT NULL DEFAULT '',
        metadata_json TEXT NOT NULL DEFAULT '{}',
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL
      );

      CREATE INDEX IF NOT EXISTS idx_wb_artifacts_project
        ON workbench_artifacts (project_id, updated_at DESC);
      CREATE INDEX IF NOT EXISTS idx_wb_artifacts_type
        ON workbench_artifacts (type, updated_at DESC);
      CREATE INDEX IF NOT EXISTS idx_wb_artifacts_asset
        ON workbench_artifacts (asset_id) WHERE asset_id IS NOT NULL;

      CREATE VIRTUAL TABLE IF NOT EXISTS workbench_artifacts_fts USING fts5(
        artifact_id UNINDEXED,
        name,
        description,
        type,
        plain_text
      );

      CREATE TRIGGER IF NOT EXISTS wb_artifacts_fts_ai AFTER INSERT ON workbench_artifacts BEGIN
        INSERT INTO workbench_artifacts_fts (artifact_id, name, description, type, plain_text)
        VALUES (new.id, new.name, new.description, new.type, new.plain_text);
      END;

      CREATE TRIGGER IF NOT EXISTS wb_artifacts_fts_au
      AFTER UPDATE OF name, description, type, plain_text ON workbench_artifacts BEGIN
        DELETE FROM workbench_artifacts_fts WHERE artifact_id = old.id;
        INSERT INTO workbench_artifacts_fts (artifact_id, name, description, type, plain_text)
        VALUES (new.id, new.name, new.description, new.type, new.plain_text);
      END;

      CREATE TRIGGER IF NOT EXISTS wb_artifacts_fts_ad AFTER DELETE ON workbench_artifacts BEGIN
        DELETE FROM workbench_artifacts_fts WHERE artifact_id = old.id;
      END;

      CREATE TABLE IF NOT EXISTS workbench_executions (
        id TEXT PRIMARY KEY,
        project_id TEXT DEFAULT NULL REFERENCES workbench_projects(id) ON DELETE SET NULL,
        workbench_id TEXT NOT NULL,
        operation_type TEXT NOT NULL,
        command_summary TEXT NOT NULL,
        cwd TEXT DEFAULT NULL,
        status TEXT NOT NULL,
        started_at INTEGER NOT NULL,
        finished_at INTEGER DEFAULT NULL,
        duration_ms INTEGER DEFAULT NULL,
        exit_code INTEGER DEFAULT NULL,
        stdout_preview TEXT NOT NULL DEFAULT '',
        stderr_preview TEXT NOT NULL DEFAULT '',
        output_artifact_id TEXT DEFAULT NULL,
        input_metadata_json TEXT NOT NULL DEFAULT '{}',
        output_metadata_json TEXT NOT NULL DEFAULT '{}',
        error_summary TEXT DEFAULT NULL
      );

      CREATE INDEX IF NOT EXISTS idx_wb_executions_workbench
        ON workbench_executions (workbench_id, started_at DESC);
      CREATE INDEX IF NOT EXISTS idx_wb_executions_status
        ON workbench_executions (status);

      CREATE TABLE IF NOT EXISTS workbench_connections (
        id TEXT PRIMARY KEY,
        workbench_id TEXT NOT NULL,
        project_id TEXT DEFAULT NULL REFERENCES workbench_projects(id) ON DELETE CASCADE,
        connection_type TEXT NOT NULL,
        display_name TEXT NOT NULL,
        read_only INTEGER NOT NULL DEFAULT 0,
        configuration_json TEXT NOT NULL DEFAULT '{}',
        secret_key_ref TEXT DEFAULT NULL,
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL
      );

      CREATE INDEX IF NOT EXISTS idx_wb_connections_workbench
        ON workbench_connections (workbench_id, updated_at DESC);

      CREATE TABLE IF NOT EXISTS workbench_templates (
        id TEXT PRIMARY KEY,
        workbench_id TEXT NOT NULL,
        name TEXT NOT NULL,
        description TEXT NOT NULL DEFAULT '',
        template_type TEXT NOT NULL,
        content TEXT NOT NULL,
        metadata_json TEXT NOT NULL DEFAULT '{}',
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL
      );

      CREATE TABLE IF NOT EXISTS workbench_rules (
        id TEXT PRIMARY KEY,
        workbench_id TEXT NOT NULL,
        project_id TEXT DEFAULT NULL REFERENCES workbench_projects(id) ON DELETE CASCADE,
        name TEXT NOT NULL,
        rule_type TEXT NOT NULL,
        source_pattern TEXT NOT NULL,
        target_pattern TEXT NOT NULL,
        configuration_json TEXT NOT NULL DEFAULT '{}',
        enabled INTEGER NOT NULL DEFAULT 1,
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL
      );

      CREATE INDEX IF NOT EXISTS idx_wb_rules_workbench
        ON workbench_rules (workbench_id, project_id, updated_at DESC);

      PRAGMA user_version = ${V3_SCHEMA_USER_VERSION};
    `)
    db.exec('COMMIT')
  } catch (err) {
    db.exec('ROLLBACK')
    throw err
  }

  return { migrated: true, backupPath }
}

export function markInterruptedExecutions(db: DatabaseSync, now: number = Date.now()): number {
  const res = db
    .prepare(
      `UPDATE workbench_executions
       SET status = 'interrupted',
           finished_at = COALESCE(finished_at, ?),
           error_summary = COALESCE(error_summary, 'Interrupted before completion')
       WHERE status = 'running'`
    )
    .run(now)
  return Number(res.changes)
}
