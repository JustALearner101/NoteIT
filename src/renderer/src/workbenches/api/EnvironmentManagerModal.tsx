import React, { useEffect, useState } from 'react'
import { Lock, Plus, Trash2, X } from 'lucide-react'
import type { ApiEnvironment, ApiEnvironmentVariable } from '@shared/api-workbench/types'

export interface EnvironmentManagerModalProps {
  open: boolean
  environments: ApiEnvironment[]
  onClose: () => void
  onSaved: (env: ApiEnvironment) => void
  onDeleted: (envId: string) => void
}

export const EnvironmentManagerModal: React.FC<EnvironmentManagerModalProps> = ({
  open,
  environments,
  onClose,
  onSaved,
  onDeleted
}) => {
  const [selectedId, setSelectedId] = useState<string>('')
  const [name, setName] = useState('Local Dev')
  const [variables, setVariables] = useState<ApiEnvironmentVariable[]>([
    { key: 'baseUrl', value: 'https://httpbin.org', isSecret: false, enabled: true }
  ])
  const [saving, setSaving] = useState(false)

  useEffect(() => {
    if (!open) return
    const first = environments[0]
    if (first) {
      setSelectedId(first.id)
      setName(first.name)
      setVariables(first.variables)
    } else {
      setSelectedId('')
      setName('Local Dev')
      setVariables([{ key: 'baseUrl', value: '', isSecret: false, enabled: true }])
    }
  }, [open, environments])

  if (!open) return null

  const handleSave = async (e: React.FormEvent): Promise<void> => {
    e.preventDefault()
    setSaving(true)
    try {
      const saved = await window.noteitAPI.apiWorkbench.saveEnvironment({
        id: selectedId,
        name,
        variables: variables.filter((v) => v.key.trim().length > 0)
      })
      onSaved(saved)
      onClose()
    } finally {
      setSaving(false)
    }
  }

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
        aria-label="Manage API Environments"
        className="w-full max-w-2xl rounded-[8px] border border-border-hairline bg-surface-elevated shadow-xl p-4 space-y-3"
      >
        <div className="flex items-center justify-between">
          <h3 className="text-[14px] font-semibold text-ink-primary">Environment &amp; Secret Variables</h3>
          <button
            type="button"
            aria-label="Close environment modal"
            onClick={onClose}
            className="p-1 text-ink-secondary hover:text-ink-primary"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={(e) => void handleSave(e)} className="space-y-3">
          <div className="flex items-center gap-2">
            <select
              aria-label="Select environment to edit"
              value={selectedId}
              onChange={(e) => {
                const id = e.target.value
                setSelectedId(id)
                const found = environments.find((env) => env.id === id)
                if (found) {
                  setName(found.name)
                  setVariables(found.variables)
                } else {
                  setName('New Environment')
                  setVariables([{ key: '', value: '', isSecret: false, enabled: true }])
                }
              }}
              className="h-8 px-2 rounded-[5px] border border-border-hairline bg-surface-recessed text-[12px] text-ink-primary"
            >
              <option value="">+ New Environment</option>
              {environments.map((env) => (
                <option key={env.id} value={env.id}>
                  {env.name}
                </option>
              ))}
            </select>

            <input
              type="text"
              required
              aria-label="Environment name"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Environment name"
              className="flex-1 h-8 px-2.5 rounded-[5px] border border-border-hairline bg-surface-recessed text-[12.5px] text-ink-primary"
            />

            {selectedId && (
              <button
                type="button"
                aria-label="Delete environment"
                onClick={async () => {
                  await window.noteitAPI.apiWorkbench.deleteEnvironment(selectedId)
                  onDeleted(selectedId)
                  onClose()
                }}
                className="h-8 px-2.5 rounded-[5px] border border-border-hairline text-red-500 hover:bg-surface-hover"
              >
                <Trash2 className="w-3.5 h-3.5" />
              </button>
            )}
          </div>

          <div className="max-h-60 overflow-y-auto space-y-1.5">
            {variables.map((v, idx) => (
              <div key={idx} className="grid grid-cols-[1fr_1fr_auto_auto] gap-2 items-center">
                <input
                  type="text"
                  value={v.key}
                  onChange={(e) =>
                    setVariables((prev) =>
                      prev.map((item, i) => (i === idx ? { ...item, key: e.target.value } : item))
                    )
                  }
                  placeholder="KEY"
                  className="h-7 px-2 rounded-[4px] border border-border-hairline bg-surface-recessed font-mono text-[12px] text-ink-primary"
                />
                <input
                  type={v.isSecret ? 'password' : 'text'}
                  value={v.value}
                  onChange={(e) =>
                    setVariables((prev) =>
                      prev.map((item, i) => (i === idx ? { ...item, value: e.target.value } : item))
                    )
                  }
                  placeholder={v.isSecret && v.secretRef ? '(stored in vault)' : 'value'}
                  className="h-7 px-2 rounded-[4px] border border-border-hairline bg-surface-recessed font-mono text-[12px] text-ink-primary"
                />
                <label className="inline-flex items-center gap-1 text-[11.5px] text-ink-secondary cursor-pointer">
                  <input
                    type="checkbox"
                    checked={v.isSecret}
                    onChange={(e) =>
                      setVariables((prev) =>
                        prev.map((item, i) =>
                          i === idx ? { ...item, isSecret: e.target.checked } : item
                        )
                      )
                    }
                  />
                  <Lock className="w-3 h-3" />
                  Secret
                </label>
                <button
                  type="button"
                  aria-label="Remove variable"
                  onClick={() => setVariables((prev) => prev.filter((_, i) => i !== idx))}
                  className="p-1 text-ink-secondary hover:text-red-500"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
            ))}
          </div>

          <div className="flex items-center justify-between pt-2 border-t border-border-subtle">
            <button
              type="button"
              onClick={() =>
                setVariables((prev) => [
                  ...prev,
                  { key: '', value: '', isSecret: false, enabled: true }
                ])
              }
              className="inline-flex items-center gap-1 h-7 px-2.5 rounded-[5px] border border-border-hairline text-[12px] text-ink-primary hover:bg-surface-hover"
            >
              <Plus className="w-3.5 h-3.5" />
              Add Variable
            </button>

            <button
              type="submit"
              disabled={saving}
              className="h-8 px-3.5 rounded-[5px] bg-[var(--cta-bg)] text-[var(--cta-fg)] text-[12px] font-medium hover:opacity-90 disabled:opacity-40"
            >
              {saving ? 'Saving…' : 'Save Environment'}
            </button>
          </div>
        </form>
      </div>
    </div>
  )
}
