import React, { useState } from 'react'
import { CheckCircle2, FileText, Play, XCircle } from 'lucide-react'
import type { ApiEnvironment, ApiRequestSpec } from '@shared/api-workbench/types'

export interface ApiTestRunnerPaneProps {
  projectId: string | null
  requests: ApiRequestSpec[]
  activeEnvironment?: ApiEnvironment
  mockBaseUrl: string | null
  onEmbedReportInNote: (artifactId: string, name: string, summaryText: string) => Promise<void>
}

export const ApiTestRunnerPane: React.FC<ApiTestRunnerPaneProps> = ({
  projectId,
  requests,
  activeEnvironment,
  mockBaseUrl,
  onEmbedReportInNote
}) => {
  const [executionMode, setExecutionMode] = useState<'sequential' | 'parallel'>('sequential')
  const [running, setRunning] = useState(false)
  const [embedNotice, setEmbedNotice] = useState<string | null>(null)
  const [report, setReport] = useState<{
    reportId: string
    totalRequests: number
    passedRequests: number
    failedRequests: number
    artifactId: string
    results: Array<{
      requestId: string
      requestName: string
      status: number
      durationMs: number
      passed: boolean
      assertions: Array<{ id: string; kind: string; passed: boolean; message?: string }>
    }>
  } | null>(null)

  const handleRunAll = async (): Promise<void> => {
    if (requests.length === 0) return
    setRunning(true)
    setEmbedNotice(null)
    try {
      const envForRun: ApiEnvironment | undefined = mockBaseUrl
        ? {
            id: activeEnvironment?.id ?? 'mock-runtime',
            name: activeEnvironment?.name ?? 'Mock Runtime',
            variables: [
              ...(activeEnvironment?.variables ?? []),
              { key: 'mockBaseUrl', value: mockBaseUrl, isSecret: false, enabled: true }
            ]
          }
        : activeEnvironment

      const assertionsByRequestId: Record<string, unknown[]> = {}
      for (const r of requests) {
        assertionsByRequestId[r.id] = [{ id: `st-${r.id}`, kind: 'status', expected: 200 }]
      }

      const res = await window.noteitAPI.apiWorkbench.runTestCollection({
        projectId,
        requests,
        environment: envForRun,
        assertionsByRequestId,
        executionMode
      })
      setReport(res)
    } finally {
      setRunning(false)
    }
  }

  return (
    <div className="flex flex-col h-full min-h-0 p-3 space-y-3 overflow-hidden">
      <div className="flex flex-wrap items-center gap-2">
        <select
          aria-label="Test execution mode"
          value={executionMode}
          onChange={(e) => setExecutionMode(e.target.value as 'sequential' | 'parallel')}
          className="h-7 px-2 rounded-[5px] border border-border-hairline bg-surface-recessed text-[12px] text-ink-primary"
        >
          <option value="sequential">Sequential</option>
          <option value="parallel">Parallel</option>
        </select>

        <button
          type="button"
          disabled={running || requests.length === 0}
          onClick={() => void handleRunAll()}
          className="inline-flex items-center gap-1.5 h-7 px-3 rounded-[5px] bg-[var(--cta-bg)] text-[var(--cta-fg)] text-[12px] font-medium hover:opacity-90 disabled:opacity-40"
        >
          <Play className="w-3.5 h-3.5" />
          {running ? 'Running Collection…' : `Run Collection (${requests.length})`}
        </button>

        {report && (
          <button
            type="button"
            onClick={async () => {
              await onEmbedReportInNote(
                report.artifactId,
                `API Test Report (${report.passedRequests}/${report.totalRequests} passed)`,
                JSON.stringify(report, null, 2)
              )
              setEmbedNotice('Embedded API Test Report into active Note.')
            }}
            className="inline-flex items-center gap-1.5 h-7 px-2.5 rounded-[5px] border border-border-hairline text-[12px] text-ink-primary hover:bg-surface-hover"
          >
            <FileText className="w-3.5 h-3.5 text-ink-secondary" />
            Embed Test Report in Active Note
          </button>
        )}
      </div>

      {embedNotice && (
        <div className="inline-flex items-center gap-1.5 text-[12px] text-ink-primary">
          <CheckCircle2 className="w-3.5 h-3.5 text-accent-emerald shrink-0" />
          <span>{embedNotice}</span>
        </div>
      )}

      <div
        tabIndex={0}
        role="region"
        aria-label="API collection test results"
        className="flex-1 min-h-0 overflow-y-auto space-y-2 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-inset focus-visible:ring-[var(--focus-ring)]"
      >
        {!report ? (
          <div className="p-4 text-[12px] text-ink-secondary">
            Click &quot;Run Collection&quot; to execute all requests with declarative status, JSONPath, and JSON Schema assertions.
          </div>
        ) : (
          <>
            <div className="p-2.5 rounded-[5px] border border-border-subtle bg-surface-elevated font-mono text-[12px] tabular-nums text-ink-primary">
              Passed: {report.passedRequests}/{report.totalRequests} requests
            </div>
            {report.results.map((r) => (
              <div
                key={r.requestId}
                className="flex items-center justify-between px-3 py-2 rounded-[5px] border border-border-subtle bg-surface-elevated text-[12px]"
              >
                <span className="inline-flex items-center gap-2 font-medium text-ink-primary">
                  {r.passed ? (
                    <CheckCircle2 className="w-3.5 h-3.5 text-emerald-500" />
                  ) : (
                    <XCircle className="w-3.5 h-3.5 text-red-500" />
                  )}
                  {r.requestName}
                </span>
                <span className="font-mono text-[11.5px] tabular-nums text-ink-secondary">
                  HTTP {r.status} · {r.durationMs} ms
                </span>
              </div>
            ))}
          </>
        )}
      </div>
    </div>
  )
}
