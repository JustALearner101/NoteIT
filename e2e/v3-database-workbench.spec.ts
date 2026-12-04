import { expect, test } from '@playwright/test'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import {
  assertZeroAxeViolations,
  bootstrapCleanWorkspace,
  launchIsolatedNoteIT
} from './helpers/bootstrap'

test.describe('NoteIT v3 Database Workbench E2E', () => {
  let tempUserDataDir: string

  test.beforeEach(() => {
    tempUserDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'noteit-e2e-db-'))
  })

  test.afterEach(() => {
    try {
      fs.rmSync(tempUserDataDir, { recursive: true, force: true })
    } catch {
      // ignore Windows cleanup lag
    }
  })

  test('executes DDL & parameterized query on PGlite, stages PK-safe grid edit, runs Explain Plan, exports DBML to Note, and passes Axe dark/light', async () => {
    const session = await launchIsolatedNoteIT(tempUserDataDir)
    try {
      await bootstrapCleanWorkspace(session.page, { pageCount: 1 })

      // 1. Open Database Workbench via Ctrl+Shift+P
      await session.page.keyboard.press('Control+Shift+P')
      await expect(session.page.getByRole('dialog')).toBeVisible()
      await session.page.keyboard.type('Database Workbench')
      const dbOption = session.page.getByRole('option', { name: /Database Workbench/i })
      await expect(dbOption).toBeVisible()
      await dbOption.click()

      await expect(session.page.getByRole('heading', { name: 'Database Workbench' })).toBeVisible()

      // 2. Execute DDL + seed rows in CodeMirror SQL editor
      const sqlEditor = session.page.getByLabel('SQL Query Editor')
      await sqlEditor.click()
      await session.page.keyboard.press('Control+A')
      await session.page.keyboard.type(
        "CREATE TABLE customers (id INT PRIMARY KEY, name TEXT, note TEXT); INSERT INTO customers VALUES (1, 'Ada', NULL), (2, 'Grace', '');",
        { delay: 2 }
      )
      await session.page.keyboard.press('Control+A')
      await session.page.getByRole('button', { name: 'Run SQL' }).click()

      // 3. Verify Catalog Explorer shows customers
      await expect(session.page.getByRole('button', { name: /customers/i })).toBeVisible({
        timeout: 15000
      })

      // 4. Parameterized query with :min_id = 1
      await sqlEditor.click()
      await session.page.keyboard.press('Control+A')
      await session.page.keyboard.type('SELECT * FROM customers WHERE id >= :min_id ORDER BY id;', {
        delay: 2
      })
      const paramInput = session.page.getByLabel('Parameter min_id')
      await expect(paramInput).toBeVisible()
      await paramInput.fill('1')
      await session.page.getByRole('button', { name: 'Run SQL' }).click()

      const gridRegion = session.page.getByRole('region', { name: 'Query results data grid' })
      await expect(gridRegion).toContainText('Ada')
      await expect(gridRegion).toContainText('NULL')
      await expect(gridRegion).toContainText('""')

      // 5. Stage inline edit on Ada -> Ada Lovelace, review SQL, and commit transaction
      await session.page.getByRole('button', { name: 'Edit name row 1' }).click()
      const cellInput = session.page.getByLabel('Edit name row 1')
      await cellInput.fill('Ada Lovelace')
      await session.page.getByRole('button', { name: 'Apply cell edit' }).click()

      await session.page.getByRole('button', { name: /Review & Apply Changes \(1\)/i }).click()
      const reviewDialog = session.page.getByRole('dialog', { name: /Review & Apply Grid Changes/i })
      await expect(reviewDialog).toContainText('UPDATE "public"."customers" SET "name" = \'Ada Lovelace\'')
      await reviewDialog.getByRole('button', { name: 'Commit Transaction' }).click()

      await expect(gridRegion).toContainText('Ada Lovelace')

      // 6. Run Explain Plan and verify Explain tree renders scan node & badge
      await session.page.getByRole('button', { name: 'Explain Plan', exact: true }).first().click()
      await expect(session.page.getByRole('region', { name: 'Explain plan tree' })).toContainText(
        /Seq Scan|Bitmap Heap Scan/i
      )

      // 7. Export Schema DBML to active Note page
      await session.page.getByRole('button', { name: 'Schema & Diff' }).click()
      await session.page.getByRole('button', { name: 'Export DBML to Note' }).click()
      await expect(session.page.getByText(/Saved & embedded DBML schema/i)).toBeVisible()

      // 8. Axe WCAG 2.1 AA in Dark & Light themes
      await assertZeroAxeViolations(session.page, 'v3 Database Workbench Dark')
      await session.page.evaluate(() => {
        document.documentElement.dataset.theme = 'archival-vellum'
        document.documentElement.classList.remove('dark')
      })
      await assertZeroAxeViolations(session.page, 'v3 Database Workbench Light')
    } finally {
      await session.app.close()
    }
  })
})
