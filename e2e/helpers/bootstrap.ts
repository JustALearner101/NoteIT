import {
  _electron as electron,
  expect,
  type ElectronApplication,
  type Page
} from '@playwright/test'
import AxeBuilder from '@axe-core/playwright'
import path from 'node:path'

export interface LaunchedNoteIT {
  app: ElectronApplication
  page: Page
  consoleErrors: string[]
}

export interface BootstrappedWorkspace {
  notebookId: string
  sectionId: string
  pageIds: string[]
}

/**
 * Launches NoteIT in an isolated NOTEIT_USER_DATA_DIR and waits until the renderer
 * shell and preload API are mounted (works on both clean-slate and populated DBs).
 */
export async function launchIsolatedNoteIT(tempUserDataDir: string): Promise<LaunchedNoteIT> {
  const consoleErrors: string[] = []
  const app = await electron.launch({
    args: [path.resolve(__dirname, '../../out/main/index.js')],
    env: {
      ...process.env,
      NOTEIT_USER_DATA_DIR: tempUserDataDir
    }
  })

  const page = await app.firstWindow()
  page.on('console', (msg) => {
    if (msg.type() === 'error') {
      consoleErrors.push(msg.text())
    }
  })
  page.on('pageerror', (err) => {
    consoleErrors.push(err.message)
  })

  await page.waitForSelector('aside, main', { timeout: 25000 })
  await page.waitForFunction(() => typeof window.noteitAPI?.getWorkspace === 'function', null, {
    timeout: 25000
  })

  return { app, page, consoleErrors }
}

/**
 * Populates a clean-slate NoteIT workspace by driving the real "Create First Notebook"
 * CTA (keeping clean-slate UX untouched for real users) and optionally creating extra
 * pages + opening their tabs so multi-tab specs have deterministic fixtures.
 */
export async function bootstrapCleanWorkspace(
  page: Page,
  opts: { pageCount?: number } = {}
): Promise<BootstrappedWorkspace> {
  const targetCount = Math.max(1, opts.pageCount ?? 2)

  const createFirstBtn = page.getByRole('button', { name: 'Create First Notebook' })
  if (await createFirstBtn.isVisible().catch(() => false)) {
    await createFirstBtn.click()
    await page.waitForSelector('[role="tablist"][aria-label="Open pages"] [role="tab"]', {
      timeout: 15000
    })
  }

  const seeded = await page.evaluate(async (desiredCount) => {
    let snap = await window.noteitAPI.getWorkspace()
    if (snap.notebooks.length === 0) {
      await window.noteitAPI.createNotebook({
        name: 'Engineering Workspace',
        icon: 'svg:compass',
        color: 'cobalt'
      })
      snap = await window.noteitAPI.getWorkspace()
    }

    const notebook = snap.notebooks[0]
    let section = snap.sections.find((s) => s.notebookId === notebook.id)
    if (!section) {
      section = await window.noteitAPI.createSection({
        notebookId: notebook.id,
        name: 'General Specs',
        color: 'cobalt'
      })
    }

    const existingPages = snap.pages.filter((p) => p.sectionId === section.id)
    const createdIds: string[] = existingPages.map((p) => p.id)

    for (let i = existingPages.length; i < desiredCount; i += 1) {
      const created = await window.noteitAPI.createPage({
        sectionId: section.id,
        title: `Spec Page ${i + 1}`,
        icon: 'svg:doc',
        mode: 'block'
      })
      createdIds.push(created.id)
    }

    return {
      notebookId: notebook.id,
      sectionId: section.id,
      pageIds: createdIds
    }
  }, targetCount)

  if (targetCount > 1) {
    // Reload once so Zustand hydrates newly created IPC pages cleanly, then open each tab.
    await page.reload()
    await page.waitForSelector('aside', { timeout: 15000 })
    const sidebar = page.locator('aside').first()
    for (let i = 1; i < targetCount; i += 1) {
      const btn = sidebar.getByRole('button', { name: new RegExp(`Spec Page ${i + 1}`) }).first()
      await btn.waitFor({ state: 'visible', timeout: 10000 })
      await btn.click()
    }
  }

  await expect(
    page.locator('[role="tablist"][aria-label="Open pages"] [role="tab"]')
  ).toHaveCount(targetCount, { timeout: 15000 })

  return seeded
}

/**
 * Runs @axe-core/playwright WCAG 2.1 A/AA checks and fails on any critical or serious violation.
 */
export async function assertZeroAxeViolations(page: Page, contextName: string): Promise<void> {
  const results = await new AxeBuilder({ page })
    .setLegacyMode(true)
    .withTags(['wcag2a', 'wcag2aa'])
    .exclude('.react-flow__renderer')
    .exclude('.xterm')
    .analyze()

  const blocking = results.violations.filter(
    (v) => v.impact === 'critical' || v.impact === 'serious'
  )

  if (blocking.length > 0) {
    const details = blocking
      .map(
        (v) => `[${v.impact}] ${v.id}: ${v.help} -> ${v.nodes.map((n) => n.html).join(' | ')}`
      )
      .join('\n')
    expect(blocking, `WCAG 2.1 AA audit failed on ${contextName}:\n${details}`).toEqual([])
  }
}
