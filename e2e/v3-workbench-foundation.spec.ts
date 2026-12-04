import { expect, test } from '@playwright/test'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import {
  assertZeroAxeViolations,
  bootstrapCleanWorkspace,
  launchIsolatedNoteIT
} from './helpers/bootstrap'

test.describe('NoteIT v3 Extensible Workbench Foundation E2E', () => {
  let tempUserDataDir: string

  test.beforeEach(() => {
    tempUserDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'noteit-e2e-v3-'))
  })

  test.afterEach(() => {
    try {
      fs.rmSync(tempUserDataDir, { recursive: true, force: true })
    } catch {
      // ignore Windows cleanup lag
    }
  })

  test('opens Diagram Workbench via Ctrl+Shift+P in split pane, saves & embeds artifact into Note, passes Axe dark/light, and persists across restart', async () => {
    const first = await launchIsolatedNoteIT(tempUserDataDir)
    try {
      await bootstrapCleanWorkspace(first.page, { pageCount: 1 })

      // 1. Open Command Palette in > command mode via Ctrl+Shift+P and launch Diagram Studio in split pane (Alt+Enter)
      await first.page.keyboard.press('Control+Shift+P')
      await expect(first.page.getByRole('dialog')).toBeVisible()
      await first.page.keyboard.type('Diagram')
      const diagOption = first.page.getByRole('option', { name: /Diagram & Schema Studio/i })
      await expect(diagOption).toBeVisible()
      await diagOption.click({ modifiers: ['Alt'] })

      // 2. Verify Diagram Workbench rendered in Split Pane
      await expect(first.page.getByRole('heading', { name: 'Diagram & Schema Studio' })).toBeVisible()

      // 3. Create project "Billing Architecture"
      await first.page.getByRole('button', { name: 'New workbench project' }).click()
      await first.page.getByRole('textbox', { name: 'New project name' }).fill('Billing Architecture')
      await first.page.getByRole('button', { name: 'Create', exact: true }).click()
      await expect(
        first.page.getByRole('combobox', { name: 'Active workbench project' })
      ).toContainText('Billing Architecture')

      // 4. Save Artifact and Embed in Active Note
      await first.page.getByRole('button', { name: 'Save Artifact' }).click()
      await first.page.getByRole('button', { name: 'Embed in Active Note' }).click()

      // 5. Verify embedded live 'artifact' block renders in left Note pane
      await expect(first.page.getByText('billing-schema.dbml').first()).toBeVisible()
      await expect(first.page.getByRole('button', { name: 'Convert to Static Block' })).toBeVisible()

      // 6. Verify 0 Axe WCAG 2.1 AA violations in Dark mode (Obsidian Studio)
      await assertZeroAxeViolations(first.page, 'v3 Workbench Split Dark')

      // 7. Switch to Light mode (Archival Vellum) and re-check Axe
      await first.page.keyboard.press('Control+Comma')
      await first.page.getByRole('button', { name: /Appearance/i }).first().click()
      await first.page.getByRole('button', { name: /Archival Vellum/i }).first().click()
      await first.page.keyboard.press('Control+Comma')
      await expect(first.page.getByRole('heading', { name: 'Diagram & Schema Studio' })).toBeVisible()
      await assertZeroAxeViolations(first.page, 'v3 Workbench Split Light (Archival Vellum)')

      expect(first.consoleErrors).toEqual([])
    } finally {
      await first.app.close()
    }

    // 8. Relaunch isolated Electron against same userDataDir and verify persistence
    const second = await launchIsolatedNoteIT(tempUserDataDir)
    try {
      await expect(second.page.getByRole('heading', { name: 'Diagram & Schema Studio' })).toBeVisible()
      await expect(second.page.getByRole('button', { name: 'Convert to Static Block' })).toBeVisible()
      expect(second.consoleErrors).toEqual([])
    } finally {
      await second.app.close()
    }
  })
})
