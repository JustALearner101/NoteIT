import React, { useEffect, useId, useState } from 'react'
import { CheckCircle2, ShieldCheck, X, XCircle } from 'lucide-react'
import { parseAndStripConnectionUri } from '@shared/db-workbench/connection-uri'
import type {
  DatabaseConnectionConfig,
  DatabaseEngine,
  DatabaseTestConnectionResult,
  SaveDbConnectionInput,
  WorkbenchDatabaseConnection
} from '@shared/db-workbench/types'

export interface ConnectionModalProps {
  open: boolean
  initialConnection?: WorkbenchDatabaseConnection | null
  onClose: () => void
  onSaved: (saved: WorkbenchDatabaseConnection) => void
}

const DEFAULT_PORTS: Record<DatabaseEngine, number | undefined> = {
  pglite: undefined,
  sqlite: undefined,
  postgres: 5432,
  oracle: 1521,
  mysql: 3306,
  mariadb: 3306,
  mssql: 1433
}

export const ConnectionModal: React.FC<ConnectionModalProps> = ({
  open,
  initialConnection,
  onClose,
  onSaved
}) => {
  const baseId = useId()
  const [uriInput, setUriInput] = useState('')
  const [uriError, setUriError] = useState<string | null>(null)

  const [name, setName] = useState('')
  const [engine, setEngine] = useState<DatabaseEngine>('postgres')
  const [host, setHost] = useState('127.0.0.1')
  const [port, setPort] = useState<string>('5432')
  const [database, setDatabase] = useState('postgres')
  const [serviceName, setServiceName] = useState('ORCL')
  const [username, setUsername] = useState('')
  const [password, setPassword] = useState('')
  const [filePath, setFilePath] = useState('')
  const [ssl, setSsl] = useState(false)
  const [oracleMode, setOracleMode] = useState<'thin' | 'thick'>('thin')
  const [readOnly, setReadOnly] = useState(false)
  const [ephemeralSecret, setEphemeralSecret] = useState(false)

  const [testing, setTesting] = useState(false)
  const [testResult, setTestResult] = useState<DatabaseTestConnectionResult | null>(null)
  const [saving, setSaving] = useState(false)
  const [saveError, setSaveError] = useState<string | null>(null)

  useEffect(() => {
    if (!open) return
    setUriInput('')
    setUriError(null)
    setTestResult(null)
    setSaveError(null)
    if (initialConnection && !initialConnection.builtIn) {
      setName(initialConnection.name)
      setEngine(initialConnection.engine)
      setHost(initialConnection.config.host ?? '127.0.0.1')
      setPort(
        initialConnection.config.port
          ? String(initialConnection.config.port)
          : String(DEFAULT_PORTS[initialConnection.engine] ?? '')
      )
      setDatabase(initialConnection.config.database ?? '')
      setServiceName(initialConnection.config.serviceName ?? '')
      setUsername(initialConnection.config.username ?? '')
      setPassword('')
      setFilePath(initialConnection.config.filePath ?? '')
      setSsl(Boolean(initialConnection.config.ssl))
      setOracleMode(initialConnection.config.oracleMode ?? 'thin')
      setReadOnly(initialConnection.readOnly)
      setEphemeralSecret(initialConnection.ephemeralSecret)
    } else {
      setName('')
      setEngine('postgres')
      setHost('127.0.0.1')
      setPort('5432')
      setDatabase('postgres')
      setServiceName('FREEPDB1')
      setUsername('postgres')
      setPassword('')
      setFilePath('')
      setSsl(false)
      setOracleMode('thin')
      setReadOnly(false)
      setEphemeralSecret(false)
    }
  }, [open, initialConnection])

  useEffect(() => {
    if (!open) return
    const onKeyDown = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [open, onClose])

  if (!open) return null

  const handleParseUri = (): void => {
    try {
      const parsed = parseAndStripConnectionUri(uriInput)
      setUriError(null)
      setEngine(parsed.engine)
      if (parsed.sanitizedConfig.host) setHost(parsed.sanitizedConfig.host)
      if (parsed.sanitizedConfig.port) setPort(String(parsed.sanitizedConfig.port))
      if (parsed.sanitizedConfig.database) setDatabase(parsed.sanitizedConfig.database)
      if (parsed.sanitizedConfig.serviceName) setServiceName(parsed.sanitizedConfig.serviceName)
      if (parsed.sanitizedConfig.username) setUsername(parsed.sanitizedConfig.username)
      if (parsed.sanitizedConfig.filePath) setFilePath(parsed.sanitizedConfig.filePath)
      setSsl(Boolean(parsed.sanitizedConfig.ssl))
      if (parsed.extractedSecret) setPassword(parsed.extractedSecret)
      if (!name.trim()) {
        setName(
          parsed.sanitizedConfig.host
            ? `${parsed.engine} (${parsed.sanitizedConfig.host})`
            : `${parsed.engine} connection`
        )
      }
      setUriInput('')
    } catch (err) {
      setUriError(err instanceof Error ? err.message : 'Unable to parse connection URI')
    }
  }

  const buildInput = (): SaveDbConnectionInput => {
    const config: DatabaseConnectionConfig = {}
    if (engine === 'sqlite' || engine === 'pglite') {
      config.filePath = filePath.trim() || (engine === 'pglite' ? 'memory://sandbox' : ':memory:')
    } else {
      config.host = host.trim() || '127.0.0.1'
      const parsedPort = Number(port)
      if (Number.isFinite(parsedPort) && parsedPort > 0) config.port = parsedPort
      if (engine === 'oracle') {
        config.serviceName = serviceName.trim() || 'ORCL'
        config.oracleMode = oracleMode
      } else {
        config.database = database.trim()
      }
      if (username.trim()) config.username = username.trim()
      if (ssl) config.ssl = true
    }

    return {
      id: initialConnection && !initialConnection.builtIn ? initialConnection.id : undefined,
      name: name.trim() || `${engine.toUpperCase()} Connection`,
      engine,
      config,
      password: password.length > 0 ? password : undefined,
      readOnly,
      ephemeralSecret
    }
  }

  const handleTest = async (): Promise<void> => {
    setTesting(true)
    setTestResult(null)
    try {
      const res = await window.noteitAPI.database.testConnection(buildInput())
      setTestResult(res)
    } catch (err) {
      setTestResult({
        ok: false,
        latencyMs: 0,
        error: err instanceof Error ? err.message : 'Connection test failed'
      })
    } finally {
      setTesting(false)
    }
  }

  const handleSave = async (e: React.FormEvent): Promise<void> => {
    e.preventDefault()
    setSaving(true)
    setSaveError(null)
    try {
      const saved = await window.noteitAPI.database.saveConnection(buildInput())
      onSaved(saved)
      onClose()
    } catch (err) {
      setSaveError(err instanceof Error ? err.message : 'Failed to save connection')
    } finally {
      setSaving(false)
    }
  }

  const isFileEngine = engine === 'sqlite' || engine === 'pglite'

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose()
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby={`${baseId}-title`}
        className="w-full max-w-lg rounded-[8px] border border-border-hairline bg-surface-elevated shadow-xl overflow-hidden"
      >
        <div className="flex items-center justify-between px-4 py-3 border-b border-border-subtle">
          <h2 id={`${baseId}-title`} className="text-[14px] font-semibold text-ink-primary">
            {initialConnection && !initialConnection.builtIn ? 'Edit Database Connection' : 'New Database Connection'}
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close connection dialog"
            className="p-1 rounded-[5px] text-ink-secondary hover:text-ink-primary hover:bg-surface-hover focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[var(--focus-ring)]"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={(e) => void handleSave(e)} className="p-4 space-y-3 max-h-[78vh] overflow-y-auto">
          {/* Quick URI Import */}
          <div className="p-2.5 rounded-[6px] border border-border-subtle bg-surface-recessed space-y-1.5">
            <label htmlFor={`${baseId}-uri`} className="block text-[11px] font-medium text-ink-secondary">
              Paste Connection URI (password is extracted and stored in OS vault)
            </label>
            <div className="flex items-center gap-2">
              <input
                id={`${baseId}-uri`}
                type="text"
                value={uriInput}
                onChange={(e) => setUriInput(e.target.value)}
                placeholder="postgresql://user:password@host:5432/dbname?sslmode=require"
                className="flex-1 h-8 px-2.5 rounded-[5px] border border-border-hairline bg-surface-elevated text-[12px] font-mono text-ink-primary focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[var(--focus-ring)]"
              />
              <button
                type="button"
                onClick={handleParseUri}
                disabled={!uriInput.trim()}
                className="h-8 px-2.5 rounded-[5px] border border-border-hairline text-[12px] text-ink-primary hover:bg-surface-hover disabled:opacity-40 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[var(--focus-ring)]"
              >
                Parse URI
              </button>
            </div>
            {uriError && <p className="text-[11px] text-red-500">{uriError}</p>}
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label htmlFor={`${baseId}-name`} className="block text-[11px] font-medium text-ink-secondary mb-1">
                Connection Name
              </label>
              <input
                id={`${baseId}-name`}
                type="text"
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Production Read Replica"
                className="w-full h-8 px-2.5 rounded-[5px] border border-border-hairline bg-surface-recessed text-[12.5px] text-ink-primary focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[var(--focus-ring)]"
              />
            </div>

            <div>
              <label htmlFor={`${baseId}-engine`} className="block text-[11px] font-medium text-ink-secondary mb-1">
                Engine
              </label>
              <select
                id={`${baseId}-engine`}
                value={engine}
                onChange={(e) => {
                  const next = e.target.value as DatabaseEngine
                  setEngine(next)
                  const defPort = DEFAULT_PORTS[next]
                  if (defPort) setPort(String(defPort))
                }}
                className="w-full h-8 px-2 rounded-[5px] border border-border-hairline bg-surface-recessed text-[12.5px] text-ink-primary focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[var(--focus-ring)]"
              >
                <option value="postgres">PostgreSQL</option>
                <option value="pglite">PGlite (Embedded WASM)</option>
                <option value="oracle">Oracle Database (Thin)</option>
                <option value="sqlite">SQLite</option>
                <option value="mysql">MySQL</option>
                <option value="mariadb">MariaDB</option>
                <option value="mssql">SQL Server (MSSQL)</option>
              </select>
            </div>
          </div>

          {isFileEngine ? (
            <div>
              <label htmlFor={`${baseId}-filepath`} className="block text-[11px] font-medium text-ink-secondary mb-1">
                {engine === 'pglite' ? 'Data Directory (or memory://sandbox)' : 'SQLite File Path (or :memory:)'}
              </label>
              <input
                id={`${baseId}-filepath`}
                type="text"
                value={filePath}
                onChange={(e) => setFilePath(e.target.value)}
                placeholder={engine === 'pglite' ? 'memory://sandbox' : 'C:\\data\\app.db'}
                className="w-full h-8 px-2.5 rounded-[5px] border border-border-hairline bg-surface-recessed text-[12px] font-mono text-ink-primary focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[var(--focus-ring)]"
              />
            </div>
          ) : (
            <>
              <div className="grid grid-cols-3 gap-3">
                <div className="col-span-2">
                  <label htmlFor={`${baseId}-host`} className="block text-[11px] font-medium text-ink-secondary mb-1">
                    Host
                  </label>
                  <input
                    id={`${baseId}-host`}
                    type="text"
                    value={host}
                    onChange={(e) => setHost(e.target.value)}
                    className="w-full h-8 px-2.5 rounded-[5px] border border-border-hairline bg-surface-recessed text-[12.5px] font-mono text-ink-primary focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[var(--focus-ring)]"
                  />
                </div>
                <div>
                  <label htmlFor={`${baseId}-port`} className="block text-[11px] font-medium text-ink-secondary mb-1">
                    Port
                  </label>
                  <input
                    id={`${baseId}-port`}
                    type="number"
                    value={port}
                    onChange={(e) => setPort(e.target.value)}
                    className="w-full h-8 px-2.5 rounded-[5px] border border-border-hairline bg-surface-recessed text-[12.5px] font-mono text-ink-primary focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[var(--focus-ring)]"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label htmlFor={`${baseId}-db`} className="block text-[11px] font-medium text-ink-secondary mb-1">
                    {engine === 'oracle' ? 'Service Name' : 'Database'}
                  </label>
                  <input
                    id={`${baseId}-db`}
                    type="text"
                    value={engine === 'oracle' ? serviceName : database}
                    onChange={(e) =>
                      engine === 'oracle' ? setServiceName(e.target.value) : setDatabase(e.target.value)
                    }
                    className="w-full h-8 px-2.5 rounded-[5px] border border-border-hairline bg-surface-recessed text-[12.5px] font-mono text-ink-primary focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[var(--focus-ring)]"
                  />
                </div>
                <div>
                  <label htmlFor={`${baseId}-user`} className="block text-[11px] font-medium text-ink-secondary mb-1">
                    Username
                  </label>
                  <input
                    id={`${baseId}-user`}
                    type="text"
                    value={username}
                    onChange={(e) => setUsername(e.target.value)}
                    className="w-full h-8 px-2.5 rounded-[5px] border border-border-hairline bg-surface-recessed text-[12.5px] font-mono text-ink-primary focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[var(--focus-ring)]"
                  />
                </div>
              </div>

              <div>
                <label htmlFor={`${baseId}-pass`} className="block text-[11px] font-medium text-ink-secondary mb-1">
                  Password {initialConnection?.hasSecret ? '(leave blank to keep existing)' : ''}
                </label>
                <input
                  id={`${baseId}-pass`}
                  type="password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  className="w-full h-8 px-2.5 rounded-[5px] border border-border-hairline bg-surface-recessed text-[12.5px] text-ink-primary focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[var(--focus-ring)]"
                />
              </div>
            </>
          )}

          <div className="flex flex-wrap items-center gap-4 pt-1">
            <label className="inline-flex items-center gap-1.5 text-[12px] text-ink-primary cursor-pointer">
              <input
                type="checkbox"
                checked={readOnly}
                onChange={(e) => setReadOnly(e.target.checked)}
                className="rounded border-border-hairline"
              />
              <ShieldCheck className="w-3.5 h-3.5 text-ink-secondary" />
              Read-Only Mode
            </label>

            {!isFileEngine && (
              <>
                <label className="inline-flex items-center gap-1.5 text-[12px] text-ink-primary cursor-pointer">
                  <input
                    type="checkbox"
                    checked={ephemeralSecret}
                    onChange={(e) => setEphemeralSecret(e.target.checked)}
                    className="rounded border-border-hairline"
                  />
                  Temporary session (do not save password)
                </label>

                <label className="inline-flex items-center gap-1.5 text-[12px] text-ink-primary cursor-pointer">
                  <input
                    type="checkbox"
                    checked={ssl}
                    onChange={(e) => setSsl(e.target.checked)}
                    className="rounded border-border-hairline"
                  />
                  Use TLS / SSL
                </label>
              </>
            )}
          </div>

          {testResult && (
            <div
              role="status"
              className={`flex items-start gap-2 p-2.5 rounded-[6px] border text-[12px] ${
                testResult.ok
                  ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300'
                  : 'border-red-500/40 bg-red-500/10 text-red-700 dark:text-red-300'
              }`}
            >
              {testResult.ok ? (
                <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
              ) : (
                <XCircle className="w-4 h-4 shrink-0 mt-0.5" />
              )}
              <div className="min-w-0">
                {testResult.ok ? (
                  <>
                    <div className="font-medium">Connected ({testResult.latencyMs} ms)</div>
                    {testResult.serverVersion && (
                      <div className="text-[11px] opacity-85 truncate">{testResult.serverVersion}</div>
                    )}
                  </>
                ) : (
                  <div className="break-words">{testResult.error || 'Connection failed'}</div>
                )}
              </div>
            </div>
          )}

          {saveError && <p className="text-[12px] text-red-500">{saveError}</p>}

          <div className="flex items-center justify-between pt-2 border-t border-border-subtle">
            <button
              type="button"
              onClick={() => void handleTest()}
              disabled={testing}
              className="h-8 px-3 rounded-[5px] border border-border-hairline text-[12px] text-ink-primary hover:bg-surface-hover disabled:opacity-50 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[var(--focus-ring)]"
            >
              {testing ? 'Testing…' : 'Test Connection'}
            </button>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={onClose}
                className="h-8 px-3 rounded-[5px] border border-border-hairline text-[12px] text-ink-secondary hover:text-ink-primary focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[var(--focus-ring)]"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={saving}
                className="h-8 px-3.5 rounded-[5px] bg-[var(--cta-bg)] text-[var(--cta-fg)] text-[12px] font-medium hover:opacity-90 disabled:opacity-50 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[var(--focus-ring)]"
              >
                {saving ? 'Saving…' : 'Save Connection'}
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  )
}
