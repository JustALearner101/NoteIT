import { expect, test } from '@playwright/test'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import {
  assertZeroAxeViolations,
  bootstrapCleanWorkspace,
  launchIsolatedNoteIT
} from './helpers/bootstrap'

test.describe('NoteIT v3 Code & Script Workbench E2E', () => {
  let tempUserDataDir: string

  test.beforeEach(() => {
    tempUserDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'noteit-e2e-code-'))
  })

  test.afterEach(() => {
    try {
      fs.rmSync(tempUserDataDir, { recursive: true, force: true })
    } catch {
      // ignore Windows cleanup lag
    }
  })

  test('formats TypeScript, runs local Node.js script, generates Java DTO artifact, runs Regex Lab, and passes Axe dark/light', async () => {
    const session = await launchIsolatedNoteIT(tempUserDataDir)
    try {
      await bootstrapCleanWorkspace(session.page, { pageCount: 1 })

      // 1. Open Code & Script Workbench via Ctrl+Shift+P
      await session.page.keyboard.press('Control+Shift+P')
      await expect(session.page.getByRole('dialog')).toBeVisible()
      await session.page.keyboard.type('Code & Script Workbench')
      const codeOption = session.page.getByRole('option', { name: /Code & Script Workbench/i })
      await expect(codeOption).toBeVisible()
      await codeOption.click()

      await expect(session.page.getByRole('heading', { name: 'Code & Script Workbench' })).toBeVisible()

      // 2. Format messy TypeScript and execute locally
      const editor = session.page.getByLabel('Code Scratchpad Editor')
      await editor.fill('const   val={a:21*2};console.log(val.a);')
      await session.page.getByRole('button', { name: 'Format', exact: true }).click()
      await expect(editor).toHaveValue(/const val = \{ a: 21 \* 2 \};/)

      await session.page.getByRole('button', { name: 'Run Script' }).click()
      await expect(session.page.getByTestId('wb-code-script-output')).toContainText('42')

      // 3. Switch to DTO Generator, generate Java 21 Record, and save artifact
      await session.page.getByRole('tab', { name: 'DTO Generator' }).click()
      const dtoPane = session.page.getByTestId('wb-code-dto-pane')
      await expect(dtoPane).toBeVisible()
      await dtoPane.getByLabel('Target').selectOption('java-record')
      await expect(dtoPane.getByLabel('Generated Model')).toHaveValue(/public record AccountModel\(/)
      await dtoPane.getByRole('button', { name: 'Save DTO Artifact' }).click()

      // 4. Switch to Regex Lab and verify test assertions evaluate
      await session.page.getByRole('tab', { name: 'Regex Lab' }).click()
      const regexPane = session.page.getByTestId('wb-code-regex-pane')
      await expect(regexPane).toBeVisible()
      await expect(regexPane.getByLabel('Passed').first()).toBeVisible()

      // 5. Axe Dark & Light checks
      await assertZeroAxeViolations(session.page, 'v3 Code Workbench Dark')

      await session.page.keyboard.press('Control+Comma')
      await session.page.getByRole('button', { name: /Appearance/i }).first().click()
      await session.page.getByRole('button', { name: /Archival Vellum/i }).first().click()
      await session.page.keyboard.press('Control+Comma')
      await expect(session.page.getByRole('heading', { name: 'Code & Script Workbench' })).toBeVisible()
      await assertZeroAxeViolations(session.page, 'v3 Code Workbench Light (Archival Vellum)')

      expect(session.consoleErrors).toEqual([])
    } finally {
      await session.app.close()
    }
  })
})
