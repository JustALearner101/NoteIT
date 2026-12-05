import React, { useEffect, useState } from 'react'
import { Settings2, X } from 'lucide-react'
import { StandardWorkbenchShell } from '@renderer/components/workbench/StandardWorkbenchShell'
import { useWorkbenchStore } from '@renderer/stores/useWorkbenchStore'
import { useWorkspaceStore } from '@renderer/stores/useWorkspaceStore'
import {
  importPostmanV21Collection,
  parseCurlCommand,
  toCurlCommand
} from '@shared/api-workbench/curl-postman-codec'
import type { MockRouteDefinition } from '@shared/api-workbench/openapi-studio'
import type {
  ApiEnvironment,
  ApiHttpResponse,
  ApiRequestSpec
} from '@shared/api-workbench/types'
import { API_WORKBENCH_MANIFEST } from './api-workbench.manifest'
import { ApiTestRunnerPane } from './ApiTestRunnerPane'
import { CollectionExplorerTree } from './CollectionExplorerTree'
import { EnvironmentManagerModal } from './EnvironmentManagerModal'
import { GraphqlExplorerPane } from './GraphqlExplorerPane'
import { HttpRequestComposer } from './HttpRequestComposer'
import { HttpResponseInspector } from './HttpResponseInspector'
import { MockServerPane } from './MockServerPane'
import { OpenApiStudioPane } from './OpenApiStudioPane'
import { RealtimeWsSsePane } from './RealtimeWsSsePane'

type ApiWorkbenchMode = 'http' | 'openapi' | 'graphql' | 'realtime' | 'mock' | 'runner'

const API_MODE_TABS: ReadonlyArray<{ id: ApiWorkbenchMode; label: string }> = [
  { id: 'http', label: 'HTTP Client' },
  { id: 'openapi', label: 'OpenAPI Studio' },
  { id: 'graphql', label: 'GraphQL' },
  { id: 'realtime', label: 'WS / SSE' },
  { id: 'mock', label: 'Mock Server' },
  { id: 'runner', label: 'Test Runner' }
]

export interface ApiWorkbenchViewProps {
  sessionId: string
}

const DEFAULT_REQUEST: ApiRequestSpec = {
  id: 'req-default-1',
  name: 'Sample GET Request',
  method: 'GET',
  url: 'https://httpbin.org/get',
  queryParams: [],
  headers: [{ key: 'Accept', value: 'application/json', enabled: true }],
  auth: { mode: 'inherit' },
  body: { mode: 'none' }
}

export const ApiWorkbenchView: React.FC<ApiWorkbenchViewProps> = ({ sessionId: _sessionId }) => {
  const projects = useWorkbenchStore((s) => s.projects)
  const activeProjectId = useWorkbenchStore(
    (s) => s.activeProjectByWorkbench[API_WORKBENCH_MANIFEST.id] ?? null
  )
  const setActiveProjectForWorkbench = useWorkbenchStore((s) => s.setActiveProjectForWorkbench)
  const createProject = useWorkbenchStore((s) => s.createProject)
  const activeProject = projects.find((p) => p.id === activeProjectId) ?? null

  const [mode, setMode] = useState<ApiWorkbenchMode>('http')
  const [requests, setRequests] = useState<ApiRequestSpec[]>([DEFAULT_REQUEST])
  const [activeRequestId, setActiveRequestId] = useState<string>(DEFAULT_REQUEST.id)
  const [mockRoutes, setMockRoutes] = useState<MockRouteDefinition[]>([])
  const [mockBaseUrl, setMockBaseUrl] = useState<string | null>(null)
  const [environments, setEnvironments] = useState<ApiEnvironment[]>([])
  const [activeEnvId, setActiveEnvId] = useState<string>('')
  const [envModalOpen, setEnvModalOpen] = useState(false)

  const [curlOpen, setCurlOpen] = useState(false)
  const [curlText, setCurlText] = useState('')
  const [curlError, setCurlError] = useState<string | null>(null)

  const [sending, setSending] = useState(false)
  const [activeRunId, setActiveRunId] = useState<string | null>(null)
  const [response, setResponse] = useState<ApiHttpResponse | null>(null)
  const [responseError, setResponseError] = useState<string | null>(null)

  useEffect(() => {
    void window.noteitAPI.apiWorkbench
      .listEnvironments()
      .then((list) => {
        setEnvironments(list)
        if (list[0]) setActiveEnvId((prev) => prev || list[0]!.id)
      })
      .catch(() => undefined)
  }, [])

  const activeRequest = requests.find((r) => r.id === activeRequestId) ?? requests[0]!

  const handleSend = async (): Promise<void> => {
    const runId = `apirun-${Date.now()}`
    setActiveRunId(runId)
    setSending(true)
    setResponseError(null)
    try {
      const res = await window.noteitAPI.apiWorkbench.sendHttpRequest({
        requestRunId: runId,
        projectId: activeProject?.id ?? null,
        request: activeRequest,
        environmentId: activeEnvId || null
      })
      setResponse(res)
    } catch (err) {
      setResponse(null)
      setResponseError(err instanceof Error ? err.message : 'HTTP request failed')
    } finally {
      setSending(false)
      setActiveRunId(null)
    }
  }

  const handleCancel = async (): Promise<void> => {
    if (activeRunId) {
      await window.noteitAPI.apiWorkbench.cancelHttpRequest(activeRunId)
    }
  }

  const handleImportCurl = (): void => {
    const parsed = parseCurlCommand(curlText)
    if (!parsed.ok) {
      setCurlError(parsed.error)
      return
    }
    setCurlError(null)
    setRequests((prev) => [parsed.request, ...prev])
    setActiveRequestId(parsed.request.id)
    setCurlText('')
    setCurlOpen(false)
  }

  const handleSaveArtifact = async (res: ApiHttpResponse): Promise<void> => {
    await window.noteitAPI.workbench.saveArtifact({
      projectId: activeProject?.id ?? null,
      workbenchId: API_WORKBENCH_MANIFEST.id,
      type: 'api.response',
      name: `${activeRequest.method}-${activeRequest.name}.json`,
      content: res.previewText,
      contentType: res.contentType || 'application/json'
    })
  }

  const handleEmbedInNote = async (res: ApiHttpResponse): Promise<void> => {
    const art = await window.noteitAPI.workbench.saveArtifact({
      projectId: activeProject?.id ?? null,
      workbenchId: API_WORKBENCH_MANIFEST.id,
      type: 'api.response',
      name: `${activeRequest.method}-${activeRequest.name}.json`,
      content: res.previewText,
      contentType: res.contentType || 'application/json'
    })
    const ws = useWorkspaceStore.getState()
    const page = ws.pages.find((p) => p.id === ws.activePageId)
    if (page) {
      await ws.updatePage({
        id: page.id,
        blocks: [
          ...page.blocks,
          {
            id: `blk-${Date.now().toString(36)}`,
            type: 'artifact',
            content: art.name,
            artifactId: art.id,
            artifactType: art.type
          }
        ]
      })
    }
  }

  const handleGenerateCollectionAndMock = (
    generatedRequests: ApiRequestSpec[],
    generatedMockRoutes: MockRouteDefinition[]
  ): void => {
    if (generatedRequests.length > 0) {
      setRequests((prev) => {
        const base =
          prev.length === 1 && prev[0]?.id === DEFAULT_REQUEST.id ? [] : prev
        const existingIds = new Set(generatedRequests.map((r) => r.id))
        return [...generatedRequests, ...base.filter((r) => !existingIds.has(r.id))]
      })
      setActiveRequestId(generatedRequests[0]!.id)
    }
    if (generatedMockRoutes.length > 0) {
      setMockRoutes(generatedMockRoutes)
    }
  }

  const handleExportTsClientToCodeWorkbench = async (
    title: string,
    tsCode: string
  ): Promise<void> => {
    const art = await window.noteitAPI.workbench.saveArtifact({
      projectId: activeProject?.id ?? null,
      workbenchId: API_WORKBENCH_MANIFEST.id,
      type: 'code.source',
      name: title,
      content: tsCode,
      contentType: 'text/typescript'
    })
    await useWorkspaceStore.getState().openWorkbenchTab('code.workbench', {
      projectId: activeProject?.id ?? undefined,
      artifactId: art.id
    })
  }

  const handleSendGraphql = async (
    url: string,
    query: string,
    variablesJson: string
  ): Promise<ApiHttpResponse> => {
    let parsedVariables: unknown = undefined
    const trimmedVars = variablesJson.trim()
    if (trimmedVars && trimmedVars !== '{}') {
      parsedVariables = JSON.parse(trimmedVars)
    }
    const gqlRequest: ApiRequestSpec = {
      id: `req-gql-${Date.now().toString(36)}`,
      name: 'GraphQL Query',
      method: 'POST',
      url,
      queryParams: [],
      headers: [
        { key: 'Content-Type', value: 'application/json', enabled: true },
        { key: 'Accept', value: 'application/json', enabled: true }
      ],
      auth: { mode: 'inherit' },
      body: {
        mode: 'json',
        raw: JSON.stringify(
          parsedVariables !== undefined ? { query, variables: parsedVariables } : { query }
        ),
        rawLanguage: 'json'
      }
    }
    return window.noteitAPI.apiWorkbench.sendHttpRequest({
      requestRunId: `apirun-gql-${Date.now()}`,
      projectId: activeProject?.id ?? null,
      request: gqlRequest,
      environmentId: activeEnvId || null
    })
  }

  const handleEmbedTestReportInNote = async (
    artifactId: string,
    name: string,
    _summaryText: string
  ): Promise<void> => {
    const ws = useWorkspaceStore.getState()
    const page = ws.pages.find((p) => p.id === ws.activePageId)
    if (page) {
      await ws.updatePage({
        id: page.id,
        blocks: [
          ...page.blocks,
          {
            id: `blk-${Date.now().toString(36)}`,
            type: 'artifact',
            content: name,
            artifactId,
            artifactType: 'api.test-report'
          }
        ]
      })
    }
  }

  return (
    <StandardWorkbenchShell
      manifest={API_WORKBENCH_MANIFEST}
      project={activeProject}
      projects={projects}
      onSelectProject={(id) => setActiveProjectForWorkbench(API_WORKBENCH_MANIFEST.id, id)}
      onCreateProject={async (name) => {
        await createProject({ name, workbenchId: API_WORKBENCH_MANIFEST.id })
      }}
      aiContextGetter={() => ({
        selectedCode: `${activeRequest.method} ${activeRequest.url}\n${activeRequest.body.raw ?? ''}`,
        errorOutput: responseError ?? undefined
      })}
      toolbarActions={
        <div className="flex items-center gap-1.5">
          <select
            aria-label="Active API environment"
            value={activeEnvId}
            onChange={(e) => setActiveEnvId(e.target.value)}
            className="h-7 px-2 rounded-[5px] border border-border-hairline bg-surface-recessed text-[12px] text-ink-primary"
          >
            <option value="">No Environment</option>
            {environments.map((env) => (
              <option key={env.id} value={env.id}>
                {env.name}
              </option>
            ))}
          </select>
          <button
            type="button"
            aria-label="Manage environments"
            onClick={() => setEnvModalOpen(true)}
            className="h-7 px-2 inline-flex items-center gap-1 rounded-[5px] border border-border-hairline text-[12px] text-ink-secondary hover:text-ink-primary hover:bg-surface-hover"
          >
            <Settings2 className="w-3.5 h-3.5" />
            Environments
          </button>
        </div>
      }
    >
      <div className="h-full min-h-0 flex flex-col overflow-hidden">
        <div
          role="tablist"
          aria-label="API Workbench modes"
          className="flex items-center gap-1 px-3 py-1.5 border-b border-border-subtle bg-surface-chrome shrink-0 overflow-x-auto"
        >
          {API_MODE_TABS.map((tab) => {
            const active = mode === tab.id
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setMode(tab.id)}
                className={`h-7 px-2.5 rounded-[5px] text-[12px] font-medium whitespace-nowrap transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[var(--focus-ring)] ${
                  active
                    ? 'border border-[var(--accent-cobalt)] bg-surface-elevated text-ink-primary'
                    : 'border border-transparent text-ink-secondary hover:text-ink-primary hover:bg-surface-hover'
                }`}
              >
                {tab.label}
                {tab.id === 'mock' && mockBaseUrl ? ' (Running)' : ''}
              </button>
            )
          })}
        </div>

        <div className="flex-1 min-h-0 overflow-hidden">
          {mode === 'http' && (
            <div className="h-full min-h-0 grid grid-cols-[240px_1fr] overflow-hidden">
              <CollectionExplorerTree
                requests={requests}
                activeRequestId={activeRequest.id}
                onSelectRequest={setActiveRequestId}
                onAddRequest={() => {
                  const next: ApiRequestSpec = {
                    id: `req-${Date.now().toString(36)}`,
                    name: 'New Request',
                    method: 'GET',
                    url: '',
                    queryParams: [],
                    headers: [],
                    auth: { mode: 'inherit' },
                    body: { mode: 'none' }
                  }
                  setRequests((prev) => [next, ...prev])
                  setActiveRequestId(next.id)
                }}
                onDeleteRequest={(id) => {
                  setRequests((prev) => {
                    const filtered = prev.filter((r) => r.id !== id)
                    if (id === activeRequestId && filtered[0]) setActiveRequestId(filtered[0].id)
                    return filtered.length > 0 ? filtered : prev
                  })
                }}
                onOpenCurlImport={() => setCurlOpen(true)}
                onImportPostmanJson={(jsonText) => {
                  try {
                    const imported = importPostmanV21Collection(jsonText)
                    if (imported.requests.length > 0) {
                      setRequests((prev) => [...imported.requests, ...prev])
                      setActiveRequestId(imported.requests[0]!.id)
                    }
                  } catch {
                    // ignore invalid json
                  }
                }}
                onCopyCurl={(req) => {
                  const cmd = toCurlCommand(req, { maskSecrets: true })
                  void navigator.clipboard?.writeText(cmd)
                }}
              />

              <div className="flex flex-col min-h-0 overflow-hidden">
                <div className="h-[48%] min-h-[180px] border-b border-border-subtle overflow-hidden">
                  <HttpRequestComposer
                    request={activeRequest}
                    sending={sending}
                    onChange={(next) =>
                      setRequests((prev) => prev.map((r) => (r.id === next.id ? next : r)))
                    }
                    onSend={() => void handleSend()}
                    onCancel={() => void handleCancel()}
                  />
                </div>

                <div className="flex-1 min-h-0 overflow-hidden">
                  <HttpResponseInspector
                    response={response}
                    error={responseError}
                    onSaveArtifact={handleSaveArtifact}
                    onEmbedInNote={handleEmbedInNote}
                  />
                </div>
              </div>
            </div>
          )}

          {mode === 'openapi' && (
            <OpenApiStudioPane
              onGenerateCollectionAndMock={handleGenerateCollectionAndMock}
              onExportTsClientToCodeWorkbench={handleExportTsClientToCodeWorkbench}
            />
          )}

          {mode === 'graphql' && <GraphqlExplorerPane onSendGraphql={handleSendGraphql} />}

          <div className={mode === 'realtime' ? 'h-full' : 'hidden'}>
            <RealtimeWsSsePane />
          </div>

          <div className={mode === 'mock' ? 'h-full' : 'hidden'}>
            <MockServerPane
              routes={mockRoutes}
              onChangeRoutes={setMockRoutes}
              onMockBaseUrlChanged={setMockBaseUrl}
            />
          </div>

          {mode === 'runner' && (
            <ApiTestRunnerPane
              projectId={activeProject?.id ?? null}
              requests={requests}
              activeEnvironment={environments.find((e) => e.id === activeEnvId)}
              mockBaseUrl={mockBaseUrl}
              onEmbedReportInNote={handleEmbedTestReportInNote}
            />
          )}
        </div>
      </div>

      <EnvironmentManagerModal
        open={envModalOpen}
        environments={environments}
        onClose={() => setEnvModalOpen(false)}
        onSaved={(saved) => {
          setEnvironments((prev) => {
            const exists = prev.some((e) => e.id === saved.id)
            return exists ? prev.map((e) => (e.id === saved.id ? saved : e)) : [saved, ...prev]
          })
          setActiveEnvId(saved.id)
        }}
        onDeleted={(envId) => {
          setEnvironments((prev) => prev.filter((e) => e.id !== envId))
          if (activeEnvId === envId) setActiveEnvId('')
        }}
      />

      {curlOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
          onMouseDown={(e) => {
            if (e.target === e.currentTarget) setCurlOpen(false)
          }}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Import cURL Command"
            className="w-full max-w-lg rounded-[8px] border border-border-hairline bg-surface-elevated shadow-xl p-4 space-y-3"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-[14px] font-semibold text-ink-primary">Import cURL</h3>
              <button
                type="button"
                aria-label="Close cURL modal"
                onClick={() => setCurlOpen(false)}
                className="p-1 text-ink-secondary hover:text-ink-primary"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <textarea
              rows={5}
              aria-label="Paste cURL command"
              value={curlText}
              onChange={(e) => setCurlText(e.target.value)}
              placeholder="curl -X POST https://api.example.com/v1/items -H 'Content-Type: application/json' -d '{...}'"
              className="w-full p-2.5 rounded-[5px] border border-border-hairline bg-surface-recessed font-mono text-[12px] text-ink-primary"
            />
            {curlError && <p className="text-[12px] text-red-500">{curlError}</p>}
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setCurlOpen(false)}
                className="h-8 px-3 rounded-[5px] border border-border-hairline text-[12px] text-ink-secondary"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleImportCurl}
                className="h-8 px-3.5 rounded-[5px] bg-[var(--cta-bg)] text-[var(--cta-fg)] text-[12px] font-medium"
              >
                Import Request
              </button>
            </div>
          </div>
        </div>
      )}
    </StandardWorkbenchShell>
  )
}
