import {
  app,
  BrowserWindow,
  dialog,
  globalShortcut,
  ipcMain,
  protocol,
  session,
  shell
} from 'electron'
import fs from 'fs'
import path from 'path'
import { pathToFileURL } from 'url'
import { initDatabase } from './db/client'
import {
  cancelIdleAssetGc,
  copyAssetFile,
  gcOrphanAssets,
  getAsset,
  getAssetFilePath,
  importAsset,
  importAssetFromPath,
  resolveAssetRequestPath,
  scheduleIdleAssetGc
} from './services/asset.service'
import { mimeForExtension, parseRangeHeader } from '@shared/assets'
import { runBackup, startBackupScheduler, stopBackupScheduler } from './services/backup.service'
import {
  collectPageAssets,
  formatTimestamp,
  pageToMarkdown,
  slugifyTitle,
  workspaceToMarkdownFiles
} from './services/export.service'
import {
  createNotebook,
  createPage,
  createQuickNote,
  createPageSnapshot,
  createSection,
  deletePage,
  deletePageSnapshot,
  getBacklinks,
  getPageVersion,
  getPageVersions,
  getWorkspaceSnapshot,
  renamePageSnapshot,
  reorderPages,
  openOrCreateDailyNote,
  registerPageMutationObserver,
  restorePageSnapshot,
  searchWorkspace,
  updateNotebookRepo,
  resetWorkspace,
  updatePage,
  updateSectionRepo
} from './services/workspace.service'
import {
  discardRepoFileChanges,
  getFileGitDiff,
  getRepoGitStatus,
  pickRepoFolder,
  readRepoDirectory,
  readRepoFile,
  writeRepoFile
} from './services/repo.service'
import {
  deleteMcpServer,
  disconnectAllMcpServers,
  listMcpServers,
  testMcpConnection,
  upsertMcpServer
} from './services/mcp.service'
import { disposeAllDatabaseSessions } from './services/db-workbench/connection-manager.service'
import { disposeAllApiSessions } from './services/api-workbench/mock-and-realtime.service'
import {
  createTerminalSession,
  detectInstalledClis,
  killAllTerminalSessions,
  killTerminal,
  listTerminalSessions,
  resizeTerminal,
  writeTerminal
} from './services/terminal.service'
import {
  closeAllSpecWatchers,
  compileSpecBundle,
  dispatchMission,
  generateMissionExecutionCommand
} from './services/spec-compiler.service'
import {
  discardWorktreeSession,
  findAgentSessionById,
  listAgentSessions,
  mergeWorktreeToMain,
  updateAgentSession
} from './services/worktree.service'
import {
  cancelAllAIChatStreams,
  cancelAIChatStream,
  executeAIChatStream,
  executeApprovedProposal
} from './services/ai.service'
import {
  getWebSearchConfig,
  saveWebSearchConfig,
  testWebSearch
} from './services/web-search.service'
import {
  deleteCompanionMemory,
  deleteCompanionProfile,
  listCompanionMemories,
  listCompanionProfiles,
  upsertCompanionMemory,
  upsertCompanionProfile
} from './services/companion.service'
import {
  getVoiceConfig,
  saveVoiceConfig,
  synthesizeVoiceAudio,
  transcribeVoiceAudio
} from './services/voice.service'
import {
  deleteProviderProfile,
  fetchProviderModels,
  getModelSlots,
  listProviderProfiles,
  saveModelSlots,
  testBuiltinProvider,
  testProviderProfile,
  THIRD_PARTY_PROVIDER_PRESETS,
  upsertProviderProfile
} from './services/provider.service'
import { detectCliBridges } from './services/cli-bridge/cli-bridge.service'
import {
  addBrowserBookmark,
  deleteBrowserBookmark,
  listBrowserBookmarks
} from './services/browser.service'
import {
  askLearnSideQuestion,
  createLearnSession,
  crystallizeLearnSessionToPage,
  deleteKgProposition,
  deleteLearnSession,
  extractKnowledgeGraph,
  getKnowledgeGraph,
  getLearnSessionDetail,
  listLearnSessions,
  submitLearnResponse,
  updateKgNodePosition
} from './services/learn.service'
import {
  createAiThread,
  deleteAiThread,
  getAiThreadWithMessages,
  listAiThreads,
  saveAiMessage,
  updateAiThread
} from './services/ai-thread.service'
import {
  cancelIdleEmbeddingSync,
  evictPageFromEmbeddingCache,
  getEmbeddingConfig,
  getEmbeddingStatus,
  hybridSemanticSearch,
  rebuildEmbeddingIndex,
  saveEmbeddingConfig,
  scheduleIdleEmbeddingSync,
  schedulePageReindex
} from './services/embedding.service'
import { deleteSecret, getEncryptionStatus, hasSecret, setSecret } from './services/secret.service'
import { readUiState, writeUiState } from './services/ui-state.service'
import { registerWorkbenchIpcHandlers } from './ipc/workbench.ipc'
import type { AIApprovalProposal, AIChatStreamRequest } from '@shared/ipc-channels'

if (process.env.NOTEIT_USER_DATA_DIR) {
  app.setPath('userData', process.env.NOTEIT_USER_DATA_DIR)
}

function writeLog(level: 'INFO' | 'WARN' | 'ERROR', message: string, detail?: unknown): void {
  try {
    const logDir = path.join(app.getPath('userData'), 'logs')
    fs.mkdirSync(logDir, { recursive: true })
    const lines = [`[${new Date().toISOString()}] [${level}] ${message}`]
    if (detail instanceof Error) {
      lines.push(detail.stack || `${detail.name}: ${detail.message}`)
    } else if (detail !== undefined) {
      lines.push(typeof detail === 'string' ? detail : JSON.stringify(detail))
    }
    fs.appendFileSync(path.join(logDir, 'noteit.log'), lines.join('\n') + '\n', 'utf-8')
  } catch {
    // Logging must never take down the main process.
  }
}

process.on('uncaughtException', (error) => {
  writeLog('ERROR', 'uncaughtException', error)
})

process.on('unhandledRejection', (reason) => {
  writeLog('ERROR', 'unhandledRejection', reason)
})

/**
 * Wajib dipanggil sebelum app.whenReady(): skema privileged tidak bisa didaftarkan
 * setelah ready. standard+secure membuat noteit-asset:// bisa dipakai <img>/<iframe>,
 * stream+supportFetchAPI supaya PDF besar bisa dilayani per-Range.
 */
protocol.registerSchemesAsPrivileged([
  {
    scheme: 'noteit-asset',
    privileges: { standard: true, secure: true, supportFetchAPI: true, stream: true }
  }
])

let mainWindow: BrowserWindow | null = null

/**
 * CSP dipasang sebagai header respons agar berlaku di dev maupun produksi.
 * 'wasm-unsafe-eval' wajib ada: Graphviz (@viz-js/viz) mengompilasi WebAssembly.
 * Longgarnya hanya ditambahkan saat dev (Vite HMR + preamble react-refresh).
 */
function buildContentSecurityPolicy(isDev: boolean): string {
  const directives = [
    "default-src 'self'",
    isDev
      ? "script-src 'self' 'wasm-unsafe-eval' 'unsafe-inline'"
      : "script-src 'self' 'wasm-unsafe-eval'",
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: blob: https: http: noteit-asset:",
    "media-src 'self' noteit-asset:",
    "frame-src 'self' https: http: noteit-asset: data: blob:",
    "object-src 'self' noteit-asset:",
    "font-src 'self' data:",
    isDev
      ? "connect-src 'self' noteit-asset: ws: http://localhost:* http://127.0.0.1:*"
      : "connect-src 'self' noteit-asset:",
    "worker-src 'self' blob:"
  ]

  return directives.join('; ')
}

function installContentSecurityPolicy(): void {
  const isDev = !app.isPackaged && Boolean(process.env['ELECTRON_RENDERER_URL'])
  const policy = buildContentSecurityPolicy(isDev)

  session.defaultSession.webRequest.onHeadersReceived((details, callback) => {
    // Hanya pasang CSP ketat NoteIT pada window utama/capture milik aplikasi sendiri,
    // jangan timpa header situs eksternal di dalam <webview>.
    if (mainWindow && details.webContentsId && details.webContentsId !== mainWindow.webContents.id) {
      callback({ responseHeaders: details.responseHeaders })
      return
    }
    const responseHeaders: Record<string, string[]> = {}
    for (const [key, value] of Object.entries(details.responseHeaders ?? {})) {
      if (key.toLowerCase() === 'content-security-policy') continue
      responseHeaders[key] = value
    }
    responseHeaders['Content-Security-Policy'] = [policy]

    callback({ responseHeaders })
  })
}

/**
 * Handler aset: noteit-asset://asset/<sha256>.<ext>.
 * Path di-resolve lewat resolveAssetRequestPath yang menolak traversal dan subfolder.
 */
function registerAssetProtocol(): void {
  protocol.handle('noteit-asset', async (request) => {
    let url: URL
    try {
      url = new URL(request.url)
    } catch {
      return new Response('Aset tidak ditemukan', { status: 404 })
    }

    if (url.hostname !== 'asset') {
      return new Response('Aset tidak ditemukan', { status: 404 })
    }

    const filePath = resolveAssetRequestPath(url.pathname)
    if (!filePath || !fs.existsSync(filePath)) {
      return new Response('Aset tidak ditemukan', { status: 404 })
    }

    const stat = fs.statSync(filePath)
    const baseHeaders: Record<string, string> = {
      'Content-Type': mimeForExtension(path.extname(filePath).slice(1)),
      'Accept-Ranges': 'bytes',
      'Cache-Control': 'no-cache'
    }

    const range = parseRangeHeader(request.headers.get('Range'), stat.size)
    if (range) {
      const length = range.end - range.start + 1
      const buffer = Buffer.alloc(length)
      const fd = fs.openSync(filePath, 'r')
      try {
        fs.readSync(fd, buffer, 0, length, range.start)
      } finally {
        fs.closeSync(fd)
      }
      return new Response(buffer, {
        status: 206,
        headers: {
          ...baseHeaders,
          'Content-Length': String(length),
          'Content-Range': `bytes ${range.start}-${range.end}/${stat.size}`
        }
      })
    }

    return new Response(fs.readFileSync(filePath), {
      status: 200,
      headers: { ...baseHeaders, 'Content-Length': String(stat.size) }
    })
  })
}

function resolveAppIconPath(): string {
  const baseDir = app.isPackaged ? process.resourcesPath : path.join(__dirname, '../../resources')
  return path.join(baseDir, 'icon.png')
}

function createWindow(): void {
  mainWindow = new BrowserWindow({
    width: 1480,
    height: 920,
    minWidth: 1024,
    minHeight: 680,
    show: false,
    frame: false,
    icon: resolveAppIconPath(),
    backgroundColor: '#141417',
    title: 'NoteIT — Obsidian Studio Workbench',
    webPreferences: {
      preload: path.join(__dirname, '../preload/index.js'),
      sandbox: true,
      contextIsolation: true,
      webviewTag: true
    }
  })

  // Keamanan <webview> In-App Browser: paksa isolasi konteks & matikan nodeIntegration di guest page.
  mainWindow.webContents.on('will-attach-webview', (_event, webPreferences, params) => {
    delete webPreferences.preload
    webPreferences.nodeIntegration = false
    webPreferences.contextIsolation = true
    if (!params.src.startsWith('http://') && !params.src.startsWith('https://') && !params.src.startsWith('about:')) {
      params.src = 'about:blank'
    }
  })

  mainWindow.on('ready-to-show', () => {
    mainWindow?.show()
  })

  mainWindow.webContents.setWindowOpenHandler((details) => {
    shell.openExternal(details.url)
    return { action: 'deny' }
  })

  mainWindow.webContents.on('render-process-gone', (_event, details) => {
    writeLog(
      'ERROR',
      `render-process-gone (reason: ${details.reason}, exitCode: ${details.exitCode})`,
      details
    )
  })

  if (!app.isPackaged && process.env['ELECTRON_RENDERER_URL']) {
    mainWindow.loadURL(process.env['ELECTRON_RENDERER_URL'])
  } else {
    mainWindow.loadFile(path.join(__dirname, '../renderer/index.html'))
  }
}

let captureWindow: BrowserWindow | null = null

/**
 * Window capture memakai renderer yang sama; query param 'window=capture' membuat
 * entry renderer hanya merender QuickCapture. Tidak ada HTML entry kedua.
 */
function createCaptureWindow(): BrowserWindow {
  if (captureWindow && !captureWindow.isDestroyed()) return captureWindow

  const win = new BrowserWindow({
    width: 680,
    height: 200,
    frame: false,
    resizable: false,
    alwaysOnTop: true,
    skipTaskbar: true,
    show: false,
    icon: resolveAppIconPath(),
    backgroundColor: '#1C1C21',
    webPreferences: {
      preload: path.join(__dirname, '../preload/index.js'),
      contextIsolation: true,
      sandbox: true
    }
  })

  win.on('ready-to-show', () => {
    win.show()
    win.focus()
  })

  // Frameless capture window tidak punya titlebar: kehilangan fokus = selesai.
  win.on('blur', () => {
    if (!win.isDestroyed()) win.hide()
  })

  win.on('closed', () => {
    captureWindow = null
  })

  if (!app.isPackaged && process.env['ELECTRON_RENDERER_URL']) {
    win.loadURL(process.env['ELECTRON_RENDERER_URL'] + '?window=capture')
  } else {
    win.loadFile(path.join(__dirname, '../renderer/index.html'), { query: { window: 'capture' } })
  }

  captureWindow = win
  return win
}

function toggleCaptureWindow(): void {
  const win = createCaptureWindow()
  if (win.isVisible()) {
    win.hide()
    return
  }
  win.show()
  win.focus()
}

/** Hotkey global bisa bentrok dengan aplikasi lain: catat, jangan pernah crash. */
function registerGlobalShortcut(accelerator: string, handler: () => void): void {
  try {
    if (!globalShortcut.register(accelerator, handler)) {
      writeLog('WARN', 'Global shortcut gagal didaftarkan: ' + accelerator)
    }
  } catch (error) {
    writeLog('WARN', 'Global shortcut gagal didaftarkan: ' + accelerator, error)
  }
}

/** Daily note dibuka di window utama: fokuskan, lalu suruh renderer pindah tab. */
function focusDailyNote(): void {
  try {
    const page = openOrCreateDailyNote()
    if (!mainWindow || mainWindow.isDestroyed()) return

    if (mainWindow.isMinimized()) mainWindow.restore()
    mainWindow.show()
    mainWindow.focus()
    mainWindow.webContents.send('workspace:navigate', page.id)
  } catch (error) {
    writeLog('ERROR', 'Gagal membuka daily note', error)
  }
}

function registerGlobalShortcuts(): void {
  registerGlobalShortcut('CommandOrControl+Shift+Space', toggleCaptureWindow)
  registerGlobalShortcut('CommandOrControl+Alt+D', focusDailyNote)
}

function registerIpcHandlers(): void {
  ipcMain.handle('workspace:get', () => getWorkspaceSnapshot())
  ipcMain.handle('workspace:createNotebook', (_e, input) => createNotebook(input))
  ipcMain.handle('workspace:createSection', (_e, input) => createSection(input))
  ipcMain.handle('workspace:createPage', (_e, input) => createPage(input))
  ipcMain.handle('workspace:updatePage', (_e, input) => updatePage(input))
  ipcMain.handle('workspace:reorderPages', (_e, input) => reorderPages(input))
  ipcMain.handle('workspace:deletePage', (_e, pageId) => {
    const result = deletePage(pageId)
    // Halaman terhapus bisa jadi satu-satunya pemakai aset: bersihkan setelah commit.
    try {
      const gc = gcOrphanAssets()
      if (gc.deleted.length > 0) {
        writeLog('INFO', `GC aset menghapus ${gc.deleted.length} aset yatim`)
      }
    } catch (error) {
      writeLog('WARN', 'GC aset gagal setelah hapus halaman', error)
    }
    return result
  })

  ipcMain.handle('workspace:getBacklinks', (_e, pageId) => getBacklinks(pageId))
  ipcMain.handle('workspace:getPageVersions', (_e, pageId) => getPageVersions(pageId))
  ipcMain.handle('workspace:getPageVersion', (_e, { pageId, versionId }) =>
    getPageVersion(pageId, versionId)
  )
  ipcMain.handle('workspace:createPageSnapshot', (_e, { pageId, label }) =>
    createPageSnapshot(pageId, label)
  )
  ipcMain.handle('workspace:restorePageSnapshot', (_e, { pageId, versionId }) =>
    restorePageSnapshot(pageId, versionId)
  )
  ipcMain.handle('workspace:deletePageSnapshot', (_e, { pageId, versionId }) =>
    deletePageSnapshot(pageId, versionId)
  )
  ipcMain.handle('workspace:renamePageSnapshot', (_e, { pageId, versionId, label }) =>
    renamePageSnapshot(pageId, versionId, label)
  )

  ipcMain.handle('workspace:search', (_e, query) => searchWorkspace(query))

  ipcMain.handle('assets:import', async () => {
    if (!mainWindow) return { assets: [], rejected: [] }

    const result = await dialog.showOpenDialog(mainWindow, {
      title: 'Impor Berkas ke NoteIT',
      properties: ['openFile', 'multiSelections']
    })
    if (result.canceled || result.filePaths.length === 0) {
      return { assets: [], rejected: [] }
    }

    const assets: ReturnType<typeof importAsset>[] = []
    const rejected: { name: string; reason: string }[] = []
    for (const filePath of result.filePaths) {
      try {
        assets.push(importAssetFromPath(filePath))
      } catch (error) {
        rejected.push({
          name: path.basename(filePath),
          reason: error instanceof Error ? error.message : String(error)
        })
      }
    }

    return { assets, rejected }
  })

  ipcMain.handle('assets:importBytes', (_e, input: { name: string; data: Uint8Array }) => {
    const name = typeof input?.name === 'string' && input.name.length > 0 ? input.name : 'aset.bin'
    const bytes = Buffer.from(input?.data ?? new Uint8Array())
    return importAsset({ data: bytes, name })
  })

  ipcMain.handle('assets:saveAs', async (_e, input: { assetId: string; name: string; ext: string }) => {
    if (!mainWindow) return { saved: false }
    const asset = getAsset(input.assetId)
    if (!asset) throw new Error('Aset tidak ditemukan.')

    const result = await dialog.showSaveDialog(mainWindow, {
      title: 'Simpan Aset dari NoteIT',
      defaultPath: asset.name || `aset.${asset.ext}`,
      filters: [{ name: 'Berkas Aset', extensions: [asset.ext] }]
    })
    if (result.canceled || !result.filePath) {
      return { saved: false }
    }

    // copyFileSync: berkas biner tidak boleh lewat writeFileSync utf-8.
    if (!copyAssetFile(asset.id, result.filePath)) {
      throw new Error('Berkas aset tidak ditemukan di workspace.')
    }
    return { saved: true, filePath: result.filePath }
  })

  ipcMain.handle('assets:openExternal', async (_e, assetId: string) => {
    const filePath = getAssetFilePath(assetId)
    if (!filePath) return { ok: false, error: 'Berkas aset tidak ditemukan.' }

    const error = await shell.openPath(filePath)
    return error ? { ok: false, error } : { ok: true }
  })

  ipcMain.handle('capture:save', (_e, text: string) => createQuickNote(text))
  ipcMain.handle('daily:open', () => openOrCreateDailyNote())

  ipcMain.handle(
    'workspace:export',
    async (
      _e,
      input: { filename: string; content: string; extension: 'md' | 'sql' | 'json' | 'svg' }
    ) => {
      if (!mainWindow) return { saved: false }
      const result = await dialog.showSaveDialog(mainWindow, {
        title: 'Ekspor Berkas dari NoteIT Workbench',
        defaultPath: `${input.filename}.${input.extension}`,
        filters: [
          { name: `${input.extension.toUpperCase()} File`, extensions: [input.extension] }
        ]
      })

      if (result.canceled || !result.filePath) {
        return { saved: false }
      }

      fs.writeFileSync(result.filePath, input.content, 'utf-8')
      return { saved: true, filePath: result.filePath }
    }
  )

  ipcMain.handle(
    'workspace:exportMarkdown',
    async (_e, input: { scope: 'page' | 'workspace'; pageId?: string }) => {
      if (!mainWindow) return { saved: false }
      const snapshot = getWorkspaceSnapshot()

      if (input.scope === 'page') {
        const page = input.pageId ? snapshot.pages.find((p) => p.id === input.pageId) : undefined
        if (!page) {
          throw new Error('Halaman tidak ditemukan untuk ekspor Markdown.')
        }

        const slug = slugifyTitle(page.title) || slugifyTitle(page.code) || 'page'
        const result = await dialog.showSaveDialog(mainWindow, {
          title: 'Ekspor Halaman ke Markdown',
          defaultPath: `${page.code}-${slug}.md`,
          filters: [{ name: 'Markdown', extensions: ['md'] }]
        })

        if (result.canceled || !result.filePath) {
          return { saved: false }
        }

        fs.writeFileSync(result.filePath, pageToMarkdown(page), 'utf-8')

        // Aset ditulis dengan copyFileSync: writeFileSync utf-8 merusak PNG/PDF.
        const pageAssets = collectPageAssets(page)
        if (pageAssets.length > 0) {
          const targetAssetsDir = path.join(path.dirname(result.filePath), 'assets')
          for (const asset of pageAssets) {
            copyAssetFile(asset.assetId, path.join(targetAssetsDir, `${asset.assetId}.${asset.ext}`))
          }
        }

        return { saved: true, filePath: result.filePath, assetCount: pageAssets.length }
      }

      const result = await dialog.showOpenDialog(mainWindow, {
        title: 'Pilih Folder Tujuan Ekspor Workspace',
        properties: ['openDirectory', 'createDirectory']
      })

      if (result.canceled || result.filePaths.length === 0) {
        return { saved: false }
      }

      const targetDir = path.join(
        result.filePaths[0],
        `noteit-export-${formatTimestamp(new Date())}`
      )
      fs.mkdirSync(targetDir, { recursive: true })

      const files = workspaceToMarkdownFiles(snapshot)
      for (const file of files) {
        fs.writeFileSync(path.join(targetDir, file.filename), file.content, 'utf-8')
      }

      // Satu salinan per aset unik, dipakai bersama semua halaman hasil ekspor.
      const assetRefs = new Map<string, { assetId: string; ext: string }>()
      for (const page of snapshot.pages) {
        for (const asset of collectPageAssets(page)) {
          assetRefs.set(asset.assetId, asset)
        }
      }
      if (assetRefs.size > 0) {
        const targetAssetsDir = path.join(targetDir, 'assets')
        for (const asset of assetRefs.values()) {
          copyAssetFile(asset.assetId, path.join(targetAssetsDir, `${asset.assetId}.${asset.ext}`))
        }
      }

      return {
        saved: true,
        filePath: targetDir,
        fileCount: files.length,
        assetCount: assetRefs.size
      }
    }
  )

  ipcMain.handle('window:minimize', () => {
    mainWindow?.minimize()
  })

  ipcMain.handle('window:maximizeToggle', () => {
    if (!mainWindow) return false
    if (mainWindow.isMaximized()) {
      mainWindow.unmaximize()
      return false
    } else {
      mainWindow.maximize()
      return true
    }
  })

  ipcMain.handle('window:close', () => {
    mainWindow?.close()
  })

  ipcMain.handle('help:openExternal', async () => {
    try {
      const candidates = [
        path.join(app.getAppPath(), 'resources', 'help', 'noteit-help.html'),
        path.join(process.cwd(), 'resources', 'help', 'noteit-help.html'),
        path.join(process.resourcesPath || '', 'help', 'noteit-help.html'),
        path.join(process.resourcesPath || '', 'resources', 'help', 'noteit-help.html')
      ]
      const found = candidates.find((p) => p && fs.existsSync(p))
      if (!found) {
        return { ok: false, error: 'Berkas noteit-help.html tidak ditemukan.' }
      }
      const fileUrl = pathToFileURL(found).toString()
      await shell.openExternal(fileUrl)
      return { ok: true, url: fileUrl }
    } catch (error) {
      const msg = error instanceof Error ? error.message : String(error)
      return { ok: false, error: msg }
    }
  })

  ipcMain.handle('workspace:runBackup', () => {
    return runBackup()
  })

  ipcMain.handle('workspace:gcAssets', () => {
    const res = gcOrphanAssets()
    return { deletedCount: res.deleted.length }
  })

  ipcMain.handle('workspace:openFolder', async (_e, target: 'workspace' | 'backups' | 'logs') => {
    const userData = app.getPath('userData')
    const folderPath =
      target === 'logs'
        ? path.join(userData, 'logs')
        : target === 'backups'
          ? path.join(userData, 'workspace', 'backups')
          : path.join(userData, 'workspace')
    fs.mkdirSync(folderPath, { recursive: true })
    await shell.openPath(folderPath)
    return { ok: true, path: folderPath }
  })

  ipcMain.handle('ai:startStream', (_e, input: AIChatStreamRequest) => {
    void executeAIChatStream(input, (event) => {
      if (mainWindow && !mainWindow.isDestroyed()) {
        mainWindow.webContents.send('ai:streamEvent', event)
      }
    })
    return { started: true }
  })
  ipcMain.handle('ai:cancelStream', (_e, requestId: string) => ({
    ok: true,
    cancelled: cancelAIChatStream(requestId)
  }))
  ipcMain.handle('ai:executeApprovedProposal', (_e, proposal: AIApprovalProposal) =>
    executeApprovedProposal(proposal)
  )

  // Agentic Web Search & URL Reader Configuration
  ipcMain.handle('webSearch:getConfig', () => getWebSearchConfig())
  ipcMain.handle('webSearch:saveConfig', (_e, input) => saveWebSearchConfig(input))
  ipcMain.handle('webSearch:test', (_e, input) => testWebSearch(input))
  ipcMain.handle('shell:openExternalUrl', async (_e, rawUrl: string) => {
    try {
      const parsed = new URL(String(rawUrl || '').trim())
      if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
        return { ok: false, error: 'Only http and https URLs can be opened externally.' }
      }
      await shell.openExternal(parsed.href)
      return { ok: true }
    } catch (error) {
      return { ok: false, error: error instanceof Error ? error.message : String(error) }
    }
  })

  // Voice Companion (Hermes-Lite + AIRI-Style Voice)
  ipcMain.handle('companion:listProfiles', () => listCompanionProfiles())
  ipcMain.handle('companion:upsertProfile', (_e, input) => upsertCompanionProfile(input))
  ipcMain.handle('companion:deleteProfile', (_e, id: string) => deleteCompanionProfile(id))
  ipcMain.handle('companion:listMemories', (_e, profileId?: string) =>
    listCompanionMemories(profileId)
  )
  ipcMain.handle('companion:upsertMemory', (_e, input) => upsertCompanionMemory(input))
  ipcMain.handle('companion:deleteMemory', (_e, id: string) => deleteCompanionMemory(id))
  ipcMain.handle('voice:getConfig', () => getVoiceConfig())
  ipcMain.handle('voice:saveConfig', (_e, input) => saveVoiceConfig(input))
  ipcMain.handle('voice:transcribe', (_e, input) => transcribeVoiceAudio(input))
  ipcMain.handle('voice:synthesize', (_e, input) => synthesizeVoiceAudio(input))

  // Hybrid Semantic Search & Int8 Embeddings
  ipcMain.handle('embeddings:getConfig', () => getEmbeddingConfig())
  ipcMain.handle('embeddings:saveConfig', (_e, input) => saveEmbeddingConfig(input))
  ipcMain.handle('embeddings:getStatus', () => getEmbeddingStatus())
  ipcMain.handle('embeddings:rebuild', () => rebuildEmbeddingIndex())

  // ADE Pilar 1: Repo Binding & Explorer
  ipcMain.handle('workspace:updateNotebookRepo', (_e, input) => updateNotebookRepo(input))
  ipcMain.handle('workspace:updateSectionRepo', (_e, input) => updateSectionRepo(input))
  ipcMain.handle('repo:pickFolder', (_e, defaultPath?: string) => pickRepoFolder(mainWindow, defaultPath))
  ipcMain.handle('repo:readDir', (_e, input: { repoPath: string; relPath?: string }) =>
    readRepoDirectory(input.repoPath, input.relPath)
  )
  ipcMain.handle(
    'repo:readFile',
    (_e, input: { repoPath: string; relPath: string; startLine?: number; endLine?: number }) =>
      readRepoFile(input.repoPath, input.relPath, {
        startLine: input.startLine,
        endLine: input.endLine
      })
  )
  ipcMain.handle('repo:getGitStatus', (_e, repoPath: string) => getRepoGitStatus(repoPath))
  ipcMain.handle('repo:getFileDiff', (_e, input: { repoPath: string; relPath: string }) =>
    getFileGitDiff(input.repoPath, input.relPath)
  )
  ipcMain.handle(
    'repo:writeFile',
    (_e, input: { repoPath: string; relPath: string; content: string }) =>
      writeRepoFile(input.repoPath, input.relPath, input.content)
  )
  ipcMain.handle('repo:discardChanges', (_e, input: { repoPath: string; relPath: string }) =>
    discardRepoFileChanges(input.repoPath, input.relPath)
  )

  // Universal MCP Client
  ipcMain.handle('mcp:listServers', () => listMcpServers())
  ipcMain.handle('mcp:upsertServer', (_e, input) => upsertMcpServer(input))
  ipcMain.handle('mcp:deleteServer', (_e, id: string) => deleteMcpServer(id))
  ipcMain.handle('mcp:testConnection', (_e, serverIdOrConfig) =>
    testMcpConnection(serverIdOrConfig)
  )

  // Encrypted Secrets (Electron safeStorage) & Durable UI State
  ipcMain.handle('secrets:set', (_e, input: { key: string; value: string }) =>
    setSecret(input.key, input.value)
  )
  ipcMain.handle('secrets:has', (_e, key: string) => hasSecret(key))
  ipcMain.handle('secrets:delete', (_e, key: string) => deleteSecret(key))
  ipcMain.handle('secrets:encryptionStatus', () => getEncryptionStatus())
  ipcMain.handle(
    'workspace:reset',
    (_e, options?: { includeSecretsAndProviders?: boolean }) => resetWorkspace(options)
  )
  ipcMain.handle('workspace:getUiState', () => readUiState())
  ipcMain.handle('workspace:saveUiState', (_e, input) => {
    writeUiState(input)
    return { ok: true }
  })

  // ADE Pilar 1: Embedded PTY Terminal Multiplexer
  ipcMain.handle('terminal:detectClis', () => detectInstalledClis())
  ipcMain.handle(
    'terminal:createSession',
    (
      _e,
      input: {
        cwd: string
        command?: string
        args?: string[]
        title?: string
        cliPresetId?: string
        cols?: number
        rows?: number
      }
    ) => {
      return createTerminalSession(input, (event) => {
        if (mainWindow && !mainWindow.isDestroyed()) {
          if (event.type === 'data') {
            mainWindow.webContents.send('terminal:data', {
              sessionId: event.sessionId,
              data: event.data
            })
          } else if (event.type === 'exit') {
            mainWindow.webContents.send('terminal:exit', {
              sessionId: event.sessionId,
              exitCode: event.exitCode
            })
          } else if (event.type === 'state-change') {
            mainWindow.webContents.send('terminal:stateChange', {
              sessionId: event.sessionId,
              state: event.state
            })
          }
        }
      })
    }
  )
  ipcMain.handle('terminal:write', (_e, input: { sessionId: string; data: string }) => {
    writeTerminal(input.sessionId, input.data)
  })
  ipcMain.handle(
    'terminal:resize',
    (_e, input: { sessionId: string; cols: number; rows: number }) => {
      resizeTerminal(input.sessionId, input.cols, input.rows)
    }
  )
  ipcMain.handle('terminal:kill', (_e, sessionId: string) => killTerminal(sessionId))
  ipcMain.handle('terminal:listSessions', () => listTerminalSessions())

  // ADE Pilar 2: Spec-to-Agent Compiler & Dispatcher
  ipcMain.handle(
    'agent:compileSpec',
    (_e, input: { pageId: string; targetCwd?: string }) => {
      const snap = getWorkspaceSnapshot()
      const targetPage = snap.pages.find((p) => p.id === input.pageId)
      const targetSec = snap.sections.find((s) => s.id === targetPage?.sectionId)
      const targetNb = snap.notebooks.find((n) => n.id === targetSec?.notebookId)
      const cwd = input.targetCwd || targetSec?.repoPathOverride || targetNb?.repoPath || process.cwd()
      return compileSpecBundle(input.pageId, cwd)
    }
  )

  ipcMain.handle(
    'agent:previewPrompt',
    (
      _e,
      input: {
        pageId: string
        presetId: any
        approvalMode: any
        customDirective?: string
      }
    ) => {
      return generateMissionExecutionCommand(
        input.presetId,
        input.approvalMode,
        input.customDirective
      )
    }
  )

  ipcMain.handle('agent:dispatchMission', (_e, input) => {
    const snap = getWorkspaceSnapshot()
    const targetPage = snap.pages.find((p) => p.id === input.pageId)
    const targetSec = snap.sections.find((s) => s.id === targetPage?.sectionId)
    const targetNb = snap.notebooks.find((n) => n.id === targetSec?.notebookId)
    const repoPath = targetSec?.repoPathOverride || targetNb?.repoPath
    if (!repoPath) {
      throw new Error('Notebook atau Section belum dihubungkan ke folder repositori.')
    }

    return dispatchMission(input, repoPath, (event) => {
      if (mainWindow && !mainWindow.isDestroyed()) {
        if (event.type === 'data') {
          mainWindow.webContents.send('terminal:data', {
            sessionId: event.sessionId,
            data: event.data
          })
        } else if (event.type === 'exit') {
          mainWindow.webContents.send('terminal:exit', {
            sessionId: event.sessionId,
            exitCode: event.exitCode
          })
          updateAgentSession(event.sessionId, {
            status: event.exitCode === 0 ? 'completed' : 'failed'
          })
          const updated = findAgentSessionById(event.sessionId)
          if (updated) mainWindow.webContents.send('agent:sessionUpdated', updated)
        } else if (event.type === 'state-change') {
          mainWindow.webContents.send('terminal:stateChange', {
            sessionId: event.sessionId,
            state: event.state
          })
          updateAgentSession(event.sessionId, { status: event.state })
          const updated = findAgentSessionById(event.sessionId)
          if (updated) mainWindow.webContents.send('agent:sessionUpdated', updated)
        }
      }
    })
  })

  // ADE Pilar 3: Worktree & Agent Mission Control
  ipcMain.handle('agent:listSessions', (_e, notebookId?: string) => {
    return listAgentSessions(notebookId)
  })

  ipcMain.handle(
    'agent:mergeWorktree',
    (_e, input: { sessionId: string; commitMessage?: string }) => {
      return mergeWorktreeToMain(input.sessionId, input.commitMessage)
    }
  )

  ipcMain.handle('agent:discardWorktree', (_e, sessionId: string) => {
    return discardWorktreeSession(sessionId)
  })

  ipcMain.handle('agent:quickApprove', (_e, sessionId: string) => {
    writeTerminal(sessionId, 'y\n')
    return { ok: true }
  })

  // v2.3 Wave 1: Unified AI Provider Registry & Headless CLI Bridges
  ipcMain.handle('providers:presets', () => THIRD_PARTY_PROVIDER_PRESETS)
  ipcMain.handle('providers:list', () => listProviderProfiles())
  ipcMain.handle('providers:upsert', (_e, input) => upsertProviderProfile(input))
  ipcMain.handle('providers:delete', (_e, id: string) => deleteProviderProfile(id))
  ipcMain.handle('providers:test', (_e, idOrConfig) => testProviderProfile(idOrConfig))
  ipcMain.handle(
    'providers:testBuiltin',
    (_e, input: { provider: 'gemini' | 'openai' | 'anthropic' | 'ollama'; modelId?: string }) =>
      testBuiltinProvider(input.provider, input.modelId)
  )
  ipcMain.handle(
    'providers:fetchModels',
    (
      _e,
      input: {
        profileId?: string
        builtinProvider?: 'gemini' | 'openai' | 'anthropic' | 'ollama'
      }
    ) => fetchProviderModels(input)
  )
  ipcMain.handle('providers:getSlots', () => getModelSlots())
  ipcMain.handle('providers:saveSlots', (_e, slots) => saveModelSlots(slots))
  ipcMain.handle('providers:detectCliBridges', () => detectCliBridges())

  // v2.3 Wave 2: Web Workbench Bookmarks
  ipcMain.handle('browser:listBookmarks', (_e, notebookId?: string) =>
    listBrowserBookmarks(notebookId)
  )
  ipcMain.handle('browser:addBookmark', (_e, input) => addBrowserBookmark(input))
  ipcMain.handle('browser:deleteBookmark', (_e, id: string) => deleteBrowserBookmark(id))

  // v2.3 Wave 3: Native Learning Workbench & Propositional Knowledge Graph
  ipcMain.handle('learn:listSessions', () => listLearnSessions())
  ipcMain.handle('learn:getSession', (_e, sessionId: string) => getLearnSessionDetail(sessionId))
  ipcMain.handle('learn:createSession', (_e, input) => createLearnSession(input))
  ipcMain.handle('learn:submitResponse', (_e, input) => submitLearnResponse(input))
  ipcMain.handle('learn:askSideQuestion', (_e, input) => askLearnSideQuestion(input))
  ipcMain.handle('learn:deleteSession', (_e, sessionId: string) => deleteLearnSession(sessionId))
  ipcMain.handle('learn:crystallizeToPage', (_e, input) => crystallizeLearnSessionToPage(input))
  ipcMain.handle('learn:getKnowledgeGraph', () => getKnowledgeGraph())
  ipcMain.handle('learn:extractKnowledgeGraph', (_e, input) => extractKnowledgeGraph(input))
  ipcMain.handle('learn:updateKgNodePosition', (_e, input: { id: string; x: number; y: number }) =>
    updateKgNodePosition(input.id, input.x, input.y)
  )
  ipcMain.handle('learn:deleteKgProposition', (_e, id: string) => deleteKgProposition(id))

  // v2.4: Unified AI Studio Persistence & Hybrid Vector Semantic Search
  ipcMain.handle('ai:threads:list', () => listAiThreads())
  ipcMain.handle('ai:threads:get', (_e, threadId: string) => getAiThreadWithMessages(threadId))
  ipcMain.handle('ai:threads:create', (_e, input) => createAiThread(input))
  ipcMain.handle('ai:threads:update', (_e, input: { threadId: string; title?: string; chatMode?: string; uiMode?: any; providerId?: string; modelId?: string }) =>
    updateAiThread(input.threadId, input)
  )
  ipcMain.handle('ai:threads:delete', (_e, threadId: string) => deleteAiThread(threadId))
  ipcMain.handle('ai:messages:save', (_e, input) => saveAiMessage(input))
  ipcMain.handle('workspace:semanticSearch', (_e, input: { query: string; limit?: number }) =>
    hybridSemanticSearch(input.query, input.limit)
  )

  registerWorkbenchIpcHandlers(ipcMain)
}

app.on('web-contents-created', (_event, contents) => {
  if (contents.getType() === 'webview') {
    contents.on('will-navigate', (navEvent, targetUrl) => {
      if (
        !targetUrl.startsWith('http://') &&
        !targetUrl.startsWith('https://') &&
        !targetUrl.startsWith('about:')
      ) {
        navEvent.preventDefault()
      }
    })
    contents.setWindowOpenHandler(({ url }) => {
      if (url.startsWith('http://') || url.startsWith('https://')) {
        if (mainWindow && !mainWindow.isDestroyed()) {
          mainWindow.webContents.send('browser:openInNewTab', url)
        } else {
          void shell.openExternal(url)
        }
      }
      return { action: 'deny' }
    })
  }
})

app.whenReady().then(() => {
  installContentSecurityPolicy()

  const workspaceDir = path.join(app.getPath('userData'), 'workspace')
  initDatabase(workspaceDir)
  registerAssetProtocol()
  startBackupScheduler(undefined, writeLog)
  registerIpcHandlers()
  createWindow()
  registerGlobalShortcuts()
  scheduleIdleAssetGc(15_000, writeLog)
  registerPageMutationObserver(({ kind, pageId }) => {
    if (kind === 'delete') evictPageFromEmbeddingCache(pageId)
    else schedulePageReindex(pageId)
  })
  scheduleIdleEmbeddingSync(10_000)

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow()
  })
})

app.on('before-quit', () => {
  cancelAllAIChatStreams()
  cancelIdleEmbeddingSync()
  cancelIdleAssetGc()
  stopBackupScheduler()
  closeAllSpecWatchers()
  killAllTerminalSessions()
  void disconnectAllMcpServers()
  void disposeAllDatabaseSessions()
  void disposeAllApiSessions()

  try {
    gcOrphanAssets()
  } catch (error) {
    writeLog('WARN', 'Orphan asset GC before quit failed', error)
  }

  try {
    const result = runBackup()
    if (!result.ok) {
      writeLog('WARN', 'Backup terakhir sebelum quit gagal', result.error)
    }
  } catch (error) {
    // Backup terakhir bersifat best-effort: kegagalan tidak boleh memblokir quit.
    writeLog('WARN', 'Backup terakhir sebelum quit gagal', error)
  }
})

app.on('will-quit', () => {
  globalShortcut.unregisterAll()
})

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit()
  }
})
