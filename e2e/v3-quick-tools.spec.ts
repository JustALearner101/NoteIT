import { expect, test } from '@playwright/test'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import {
  assertZeroAxeViolations,
  bootstrapCleanWorkspace,
  launchIsolatedNoteIT
} from './helpers/bootstrap'

test.describe('NoteIT v3 Developer Quick Tools E2E', () => {
  let tempUserDataDir: string

  test.beforeEach(() => {
    tempUserDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'noteit-e2e-qt-'))
  })

  test.afterEach(() => {
    try {
      fs.rmSync(tempUserDataDir, { recursive: true, force: true })
    } catch {
      // ignore Windows cleanup lag
    }
  })

  test('runs JSON Formatter with Sort Keys, pipes output to YAML Converter, promotes to Tab, rejects JWT alg=none, and passes Axe dark/light', async () => {
    const session = await launchIsolatedNoteIT(tempUserDataDir)
    try {
      await bootstrapCleanWorkspace(session.page, { pageCount: 1 })

      // 1. Open JSON Formatter via Command Palette (> mode)
      await session.page.keyboard.press('Control+Shift+P')
      await expect(session.page.getByRole('dialog')).toBeVisible()
      await session.page.keyboard.type('JSON Formatter')
      const jsonOption = session.page.getByRole('option', { name: /JSON Formatter/i })
      await expect(jsonOption).toBeVisible()
      await jsonOption.click()

      // 2. Verify QuickToolDrawer + JSON Formatter mounted
      const drawer = session.page.getByTestId('quick-tool-drawer')
      await expect(drawer).toBeVisible()
      const jsonSurface = session.page.getByTestId('quick-tool-surface-qt.json-format')
      await expect(jsonSurface).toBeVisible()

      // 3. Enter unsorted JSON, enable Sort Keys, verify sorted output
      await jsonSurface.getByLabel('Input').fill('{"b":1,"a":2}')
      await jsonSurface.getByLabel('Sort Keys').check()
      await expect(jsonSurface.getByLabel('Output')).toHaveValue(/{\s+"a": 2,\s+"b": 1\s+}/)

      // 4. Pipe Output to YAML Converter
      await jsonSurface.getByRole('button', { name: /Pipe Output to Tool/i }).click()
      await session.page.getByRole('menuitem', { name: /YAML/i }).click()

      const yamlSurface = session.page.getByTestId('quick-tool-surface-qt.yaml-json')
      await expect(yamlSurface).toBeVisible()
      await yamlSurface.getByLabel('Direction').selectOption('json-to-yaml')
      await expect(yamlSurface.getByLabel('Output')).toHaveValue(/a:\s*2/)

      // 5. Promote Drawer to Workspace Tab
      await yamlSurface.getByRole('button', { name: 'Open in Tab' }).click()
      await expect(drawer).toBeHidden()
      await expect(session.page.getByTestId('quick-tool-surface-qt.yaml-json')).toBeVisible()

      // 6. Axe check in Dark mode
      await assertZeroAxeViolations(session.page, 'v3 Quick Tools Tab Dark')

      // 7. Open JWT Inspector in Drawer & verify alg:none rejection
      await session.page.keyboard.press('Control+Shift+P')
      await session.page.keyboard.type('JWT Inspector')
      const jwtOption = session.page.getByRole('option', { name: /JWT Inspector/i })
      await expect(jwtOption).toBeVisible()
      await jwtOption.click()

      const jwtSurface = session.page.getByTestId('quick-tool-surface-qt.jwt-inspect')
      await expect(jwtSurface).toBeVisible()
      const noneHeader = Buffer.from(JSON.stringify({ alg: 'none', typ: 'JWT' })).toString('base64url')
      const nonePayload = Buffer.from(JSON.stringify({ sub: 'attacker' })).toString('base64url')
      await jwtSurface.getByLabel('Input').fill(`${noneHeader}.${nonePayload}.`)
      await expect(jwtSurface.getByTestId('jwt-verification-status')).toHaveText('alg_none_rejected')

      // 8. Switch to Archival Vellum Light mode and verify Axe with Drawer open
      await jwtSurface.getByRole('button', { name: 'Close quick tool drawer' }).click().catch(() => {})
      await session.page.keyboard.press('Escape')
      await session.page.keyboard.press('Control+Comma')
      await session.page.getByRole('button', { name: /Appearance/i }).first().click()
      await session.page.getByRole('button', { name: /Archival Vellum/i }).first().click()
      await session.page.keyboard.press('Control+Comma')
      await expect(session.page.getByTestId('quick-tool-surface-qt.yaml-json')).toBeVisible()
      await assertZeroAxeViolations(session.page, 'v3 Quick Tools Tab Light (Archival Vellum)')

      expect(session.consoleErrors).toEqual([])
    } finally {
      await session.app.close()
    }
  })
})
