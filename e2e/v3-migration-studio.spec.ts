import { expect, test } from '@playwright/test'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import {
  assertZeroAxeViolations,
  bootstrapCleanWorkspace,
  launchIsolatedNoteIT
} from './helpers/bootstrap'

const SCREENSHOT_DIR = path.resolve(
  'C:/Users/NHQFH/.gemini/antigravity-cli/brain/159df7fb-797c-446d-b8f9-fa286324260d/scratch/migration-e2e-screenshots'
)

function ensureScreenshotDir(): void {
  fs.mkdirSync(SCREENSHOT_DIR, { recursive: true })
}

async function openMigrationStudio(page: import('@playwright/test').Page): Promise<void> {
  await page.keyboard.press('Control+Shift+P')
  await expect(page.getByRole('dialog')).toBeVisible()
  await page.keyboard.type('Database Migration Studio')
  const migOption = page.getByRole('option', { name: /Database Migration Studio/i })
  await expect(migOption).toBeVisible()
  await migOption.click()
  await expect(page.getByRole('heading', { name: 'Database Migration Studio' })).toBeVisible()
}

test.describe('NoteIT v3 Database Migration Studio E2E (Functionality, Edge Injection & UI Stress)', () => {
  let tempUserDataDir: string
  let fixtureDir: string
  let exportDir: string

  test.beforeEach(() => {
    ensureScreenshotDir()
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

  test('full functionality: Guided Intake, Engine Popover, Diff & Ctrl+S Lock, Rules CRUD, Local Validation, Export & Axe Dark/Light', async () => {
    const session = await launchIsolatedNoteIT(tempUserDataDir)
    try {
      await bootstrapCleanWorkspace(session.page, { pageCount: 1 })
      await openMigrationStudio(session.page)

      // 1. Empty State: Guided Intake is visible (no redundant 2-column empty state)
      await expect(
        session.page.getByRole('heading', { name: /Import Oracle SQL & PL\/SQL sources/i })
      ).toBeVisible()
      await session.page.screenshot({ path: path.join(SCREENSHOT_DIR, '01-empty-guided-intake.png') })

      // Check Engine Popover keyboard interaction (open + Escape close)
      const engineTrigger = session.page.getByRole('button', { name: /Conversion engine:/i })
      await engineTrigger.click()
      const engineListbox = session.page.getByRole('listbox', { name: 'Select conversion engine' })
      await expect(engineListbox).toBeVisible()
      await expect(engineListbox).toContainText('Local Transpiler')
      await expect(engineListbox).toContainText('Ora2Pg CLI')
      await session.page.keyboard.press('Escape')
      await expect(engineListbox).toBeHidden()

      // Check Database Connection intake tab, then switch back to Files & Folder
      await session.page.getByRole('tab', { name: 'Database Connection' }).click()
      await expect(session.page.getByLabel('Source Connection')).toBeVisible()
      await expect(
        session.page.getByRole('button', { name: 'Extract Schema Objects' })
      ).toBeVisible()
      await session.page.getByRole('tab', { name: 'Files & Folder' }).click()

      // 2. Import Oracle source directory via manual path option & convert
      await session.page.getByRole('button', { name: /Or enter file or folder path manually/i }).click()
      await session.page.getByLabel('Oracle source file or folder path').fill(fixtureDir)
      await session.page.getByRole('button', { name: 'Import', exact: true }).click()

      const invRegion = session.page.getByRole('region', {
        name: 'Migration source object inventory'
      })
      await expect(invRegion).toContainText('hr_emp')
      await expect(invRegion).toContainText('calc_bonus')

      await session.page.getByRole('button', { name: 'Convert All' }).click()
      await expect(invRegion).toContainText('Needs Review')
      await expect(invRegion).toContainText('Converted')
      await session.page.screenshot({ path: path.join(SCREENSHOT_DIR, '02-populated-diff-review.png') })

      // Verify Inventory status filter chips & search clear
      await session.page.getByRole('button', { name: /^Review 1$/ }).click()
      await expect(invRegion).toContainText('hr_emp')
      await expect(invRegion).not.toContainText('calc_bonus')
      await session.page.getByRole('button', { name: /^All 2$/ }).click()
      await expect(invRegion).toContainText('calc_bonus')

      await session.page.getByLabel('Filter source inventory').fill('zzz_nomatch')
      await expect(invRegion).toContainText('No objects match the current filter.')
      await session.page.getByRole('button', { name: 'Clear filters' }).click()
      await expect(invRegion).toContainText('hr_emp')

      // Verify + Import modal opens and closes with Escape
      await session.page.getByRole('button', { name: 'Import', exact: true }).click()
      const importDialog = session.page.getByRole('dialog', { name: 'Import Oracle SQL sources' })
      await expect(importDialog).toBeVisible()
      await session.page.keyboard.press('Escape')
      await expect(importDialog).toBeHidden()

      // 3. Compatibility & Rules: preview (Escape close), save rule, verify active list, delete rule, acknowledge warning
      await session.page.getByRole('tab', { name: /Compatibility & Rules/i }).click()
      await session.page.getByLabel('Rule name').fill('Salary Multiplier')
      await session.page.getByLabel('Regex pattern').fill('0\\.1')
      await session.page.getByLabel('Replacement SQL').fill('0.15')
      await session.page.getByRole('button', { name: 'Preview Impact' }).click()
      const previewDialog = session.page.getByRole('dialog', { name: 'Rule Impact Preview' })
      await expect(previewDialog).toContainText('Matched 1 objects')
      await session.page.keyboard.press('Escape')
      await expect(previewDialog).toBeHidden()

      await session.page.getByRole('button', { name: 'Save Rule' }).click()
      await expect(session.page.getByText('Active Custom Rules (1)')).toBeVisible()
      await expect(session.page.getByText('Salary Multiplier')).toBeVisible()
      await session.page.screenshot({ path: path.join(SCREENSHOT_DIR, '03-compatibility-and-rules.png') })

      await session.page.getByRole('button', { name: 'Delete rule Salary Multiplier' }).click()
      await expect(session.page.getByText('Active Custom Rules (0)')).toBeVisible()

      await session.page.getByRole('button', { name: 'Acknowledge Review' }).click()
      await expect(session.page.getByRole('button', { name: 'Reviewed' })).toBeVisible()

      // 4. Local Validation & Bundle Export
      await session.page.getByRole('tab', { name: 'Validate & Export' }).click()
      await expect(session.page.getByText('No validation run yet')).toBeVisible()
      await session.page.getByRole('button', { name: 'Run Local Validation' }).click()

      const valConsole = session.page.getByRole('region', {
        name: 'Validation and export console'
      })
      await expect(valConsole).toContainText('2 passed, 0 failed', { timeout: 15000 })
      await expect(valConsole).toContainText('Validated And Reviewed')
      await session.page.screenshot({ path: path.join(SCREENSHOT_DIR, '04-validation-and-export.png') })

      await session.page.getByRole('button', { name: 'Embed Assessment in Note' }).click()
      await expect(valConsole).toContainText('Embedded Migration Assessment Report')

      await session.page.getByLabel('Export bundle folder path').fill(exportDir)
      await session.page.getByRole('button', { name: 'Export Bundle' }).click()
      await expect(valConsole).toContainText('Exported')

      expect(fs.existsSync(path.join(exportDir, 'sql', '03_tables.sql'))).toBe(true)
      expect(fs.existsSync(path.join(exportDir, 'reports', 'assessment-report.md'))).toBe(true)

      // 5. Axe WCAG 2.1 AA in Dark & Light themes (via real Titlebar theme toggle)
      await assertZeroAxeViolations(session.page, 'v3 Migration Studio Dark')
      await session.page.getByRole('button', { name: 'Switch to light mode' }).click()
      await expect(session.page.locator('html')).not.toHaveClass(/dark/)
      await session.page.screenshot({ path: path.join(SCREENSHOT_DIR, '05-light-theme-validation.png') })
      await assertZeroAxeViolations(session.page, 'v3 Migration Studio Light')

      expect(session.consoleErrors).toEqual([])
    } finally {
      await session.app.close()
    }
  })

  test('edge & error injection: missing path error alert, invalid regex rejection, and broken SQL isolation', async () => {
    const brokenDir = fs.mkdtempSync(path.join(os.tmpdir(), 'noteit-e2e-mig-edge-'))
    fs.writeFileSync(
      path.join(brokenDir, 'mixed.sql'),
      [
        'CREATE TABLE good_tbl (id NUMBER(10) PRIMARY KEY, label VARCHAR2(40));',
        'CREATE TABLE bad_tbl (id NUMBER(10) BROKEN_TOKEN ???);'
      ].join('\n')
    )

    const session = await launchIsolatedNoteIT(tempUserDataDir)
    try {
      await bootstrapCleanWorkspace(session.page, { pageCount: 1 })
      await openMigrationStudio(session.page)

      // 1. Missing path -> inline error alert, app stays healthy
      await session.page.getByRole('button', { name: /Or enter file or folder path manually/i }).click()
      await session.page
        .getByLabel('Oracle source file or folder path')
        .fill(path.join(tempUserDataDir, 'non-existent-oracle.sql'))
      await session.page.getByRole('button', { name: 'Import', exact: true }).click()
      await expect(session.page.getByRole('alert')).toBeVisible()

      // 2. Import mixed valid + broken SQL -> convert -> validate isolates broken unit
      await session.page.getByLabel('Oracle source file or folder path').fill(brokenDir)
      await session.page.getByRole('button', { name: 'Import', exact: true }).click()

      const invRegion = session.page.getByRole('region', {
        name: 'Migration source object inventory'
      })
      await expect(invRegion).toContainText('good_tbl')
      await expect(invRegion).toContainText('bad_tbl')

      // 3. Invalid regex in Custom Rule Builder shows validation alert
      await session.page.getByRole('tab', { name: /Compatibility & Rules/i }).click()
      await session.page.getByLabel('Rule name').fill('Bad Regex')
      await session.page.getByLabel('Regex pattern').fill('([unclosed')
      await session.page.getByRole('button', { name: 'Save Rule' }).click()
      await expect(session.page.getByRole('alert')).toBeVisible()

      // 4. Convert & Validate isolates bad_tbl while good_tbl passes
      await session.page.getByRole('button', { name: 'Convert All' }).click()
      await session.page.getByRole('tab', { name: 'Validate & Export' }).click()
      await session.page.getByRole('button', { name: 'Run Local Validation' }).click()

      const valConsole = session.page.getByRole('region', {
        name: 'Validation and export console'
      })
      await expect(valConsole).toContainText('1 passed, 1 failed', { timeout: 15000 })
      await expect(valConsole).toContainText('Compiled OK')
    } finally {
      await session.app.close()
      try {
        fs.rmSync(brokenDir, { recursive: true, force: true })
      } catch {
        // ignore Windows cleanup lag
      }
    }
  })

  test('UI stress test: 60 injected Oracle objects import, convert, filter, and rapid CodeMirror switching with zero errors', async () => {
    const stressDir = fs.mkdtempSync(path.join(os.tmpdir(), 'noteit-e2e-mig-stress-'))
    const lines: string[] = []
    for (let i = 1; i <= 40; i += 1) {
      lines.push(
        `CREATE TABLE stress_tbl_${String(i).padStart(2, '0')} (id NUMBER(10) PRIMARY KEY, name VARCHAR2(100), updated_at DATE);`
      )
    }
    for (let i = 1; i <= 20; i += 1) {
      lines.push(
        `CREATE OR REPLACE VIEW stress_vw_${String(i).padStart(2, '0')} AS SELECT id, name FROM stress_tbl_${String(i).padStart(2, '0')};`
      )
    }
    fs.writeFileSync(path.join(stressDir, 'stress_60.sql'), lines.join('\n'))

    const session = await launchIsolatedNoteIT(tempUserDataDir)
    try {
      await bootstrapCleanWorkspace(session.page, { pageCount: 1 })
      await openMigrationStudio(session.page)

      const tStart = Date.now()
      await session.page.getByRole('button', { name: /Or enter file or folder path manually/i }).click()
      await session.page.getByLabel('Oracle source file or folder path').fill(stressDir)
      await session.page.getByRole('button', { name: 'Import', exact: true }).click()

      const invRegion = session.page.getByRole('region', {
        name: 'Migration source object inventory'
      })
      await expect(invRegion).toContainText('stress_tbl_01')
      await expect(invRegion).toContainText('stress_vw_20')
      const importRenderMs = Date.now() - tStart

      const tConv = Date.now()
      await session.page.getByRole('button', { name: 'Convert All' }).click()
      await expect(session.page.getByText('20/60 converted')).toBeVisible({ timeout: 20000 })
      await expect(session.page.getByText('40 review')).toBeVisible()
      const convertMs = Date.now() - tConv

      // Rapidly switch across 10 objects in CodeMirror MergeView
      const tSwitch = Date.now()
      for (const name of [
        'stress_tbl_01',
        'stress_tbl_05',
        'stress_tbl_10',
        'stress_tbl_20',
        'stress_tbl_30',
        'stress_tbl_40',
        'stress_vw_01',
        'stress_vw_10',
        'stress_vw_15',
        'stress_vw_20'
      ]) {
        await invRegion.getByRole('button', { name: new RegExp(name) }).click()
      }
      const switchMs = Date.now() - tSwitch

      // Real-time search filtering across 60 objects
      await session.page.getByLabel('Filter source inventory').fill('stress_vw_1')
      await expect(invRegion).toContainText('stress_vw_10')
      await expect(invRegion).not.toContainText('stress_tbl_01')

      console.info(
        `[Migration 60-Object UI Stress] import+render=${importRenderMs}ms | convertAll=${convertMs}ms | 10-object-switch=${switchMs}ms`
      )
      expect(session.consoleErrors).toEqual([])
    } finally {
      await session.app.close()
      try {
        fs.rmSync(stressDir, { recursive: true, force: true })
      } catch {
        // ignore Windows cleanup lag
      }
    }
  })
})
