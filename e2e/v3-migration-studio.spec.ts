import { expect, test } from '@playwright/test'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import {
  assertZeroAxeViolations,
  bootstrapCleanWorkspace,
  launchIsolatedNoteIT
} from './helpers/bootstrap'

test.describe('NoteIT v3 Database Migration Studio E2E', () => {
  let tempUserDataDir: string
  let fixtureDir: string
  let exportDir: string

  test.beforeEach(() => {
    tempUserDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'noteit-e2e-mig-'))
    fixtureDir = fs.mkdtempSync(path.join(os.tmpdir(), 'noteit-e2e-mig-src-'))
    exportDir = path.join(tempUserDataDir, 'mig-bundle')

    fs.writeFileSync(
      path.join(fixtureDir, 'hr_tables.sql'),
      'CREATE TABLE hr_emp (id NUMBER(10) PRIMARY KEY, full_name VARCHAR2(80), hired_at DATE);'
    )
    fs.writeFileSync(
      path.join(fixtureDir, 'calc_bonus.pkb'),
      'CREATE OR REPLACE FUNCTION calc_bonus(p_sal IN NUMBER(10,2)) RETURN NUMBER(10,2) IS BEGIN RETURN NVL(p_sal, 0) * 0.1; END;'
    )
  })

  test.afterEach(() => {
    for (const dir of [tempUserDataDir, fixtureDir]) {
      try {
        fs.rmSync(dir, { recursive: true, force: true })
      } catch {
        // ignore Windows cleanup lag
      }
    }
  })

  test('imports Oracle sources, converts, previews custom rule, validates on PGlite, exports bundle, and passes Axe dark/light', async () => {
    const session = await launchIsolatedNoteIT(tempUserDataDir)
    try {
      await bootstrapCleanWorkspace(session.page, { pageCount: 1 })

      // 1. Open Database Migration Studio via Ctrl+Shift+P
      await session.page.keyboard.press('Control+Shift+P')
      await expect(session.page.getByRole('dialog')).toBeVisible()
      await session.page.keyboard.type('Database Migration Studio')
      const migOption = session.page.getByRole('option', { name: /Database Migration Studio/i })
      await expect(migOption).toBeVisible()
      await migOption.click()

      await expect(
        session.page.getByRole('heading', { name: 'Database Migration Studio' })
      ).toBeVisible()

      // 2. Import Oracle source directory & convert
      await session.page.getByLabel('Oracle source file or folder paths').fill(fixtureDir)
      await session.page.getByRole('button', { name: 'Import Sources' }).click()

      const invRegion = session.page.getByRole('region', {
        name: 'Migration source object inventory'
      })
      await expect(invRegion).toContainText('hr_emp')
      await expect(invRegion).toContainText('calc_bonus')

      await session.page.getByRole('button', { name: 'Convert All' }).click()
      await expect(invRegion).toContainText('Needs Review')
      await expect(invRegion).toContainText('Converted')

      // 3. Compatibility & Rules: preview rule impact + acknowledge semantic review
      await session.page.getByRole('button', { name: /Compatibility & Rules/i }).click()
      await session.page.getByLabel('Custom rule name').fill('Salary Multiplier')
      await session.page.getByLabel('Custom rule regex pattern').fill('0\\.1')
      await session.page.getByLabel('Custom rule replacement').fill('0.15')
      await session.page.getByRole('button', { name: 'Preview Rule Impact' }).click()
      await expect(session.page.getByRole('dialog', { name: 'Rule Impact Preview' })).toContainText(
        'Matched 1 objects'
      )
      await session.page.getByRole('button', { name: 'Close rule preview' }).click()

      await session.page.getByRole('button', { name: 'Acknowledge Semantic Review' }).click()
      await expect(session.page.getByRole('button', { name: 'Reviewed' })).toBeVisible()

      // 4. PGlite Validation & Bundle Export
      await session.page.getByRole('button', { name: 'PGlite Validation & Export' }).click()
      await session.page.getByRole('button', { name: 'Validate in Local PGlite' }).click()

      const valConsole = session.page.getByRole('region', {
        name: 'Validation and export console'
      })
      await expect(valConsole).toContainText('2 passed, 0 failed', { timeout: 15000 })
      await expect(valConsole).toContainText('validated_and_reviewed')

      await session.page.getByRole('button', { name: 'Embed Assessment in Active Note' }).click()
      await expect(valConsole).toContainText('Embedded Migration Assessment Report')

      await session.page.getByLabel('Export bundle folder path').fill(exportDir)
      await session.page.getByRole('button', { name: 'Export Migration Bundle' }).click()
      await expect(valConsole).toContainText('Exported')

      expect(fs.existsSync(path.join(exportDir, 'sql', '03_tables.sql'))).toBe(true)
      expect(fs.existsSync(path.join(exportDir, 'reports', 'assessment-report.md'))).toBe(true)

      // 5. Axe WCAG 2.1 AA in Dark & Light themes
      await assertZeroAxeViolations(session.page, 'v3 Migration Studio Dark')
      await session.page.evaluate(() => {
        document.documentElement.dataset.theme = 'archival-vellum'
        document.documentElement.classList.remove('dark')
      })
      await assertZeroAxeViolations(session.page, 'v3 Migration Studio Light')
    } finally {
      await session.app.close()
    }
  })
})
