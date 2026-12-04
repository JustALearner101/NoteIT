import { describe, expect, it } from 'vitest'
import { mapMssqlCatalogRows, mssqlAdapter } from './mssql.adapter'
import { mapMysqlCatalogRows, mysqlAdapter } from './mysql.adapter'
import { mapOracleCatalogRows, oracleAdapter } from './oracle.adapter'

describe('Enterprise Database Adapters (Oracle Thin, MySQL/MariaDB, MSSQL)', () => {
  it('maps Oracle ALL_* catalog rows including packages, procedures, PK/FK, and indexes', () => {
    const snapshot = mapOracleCatalogRows('conn-ora-1', 'FREEPDB1', {
      tables: [
        { OWNER: 'HR', TABLE_NAME: 'EMPLOYEES', KIND: 'table', NUM_ROWS: 107 },
        { OWNER: 'HR', TABLE_NAME: 'EMP_DETAILS_VIEW', KIND: 'view', NUM_ROWS: null }
      ],
      columns: [
        {
          OWNER: 'HR',
          TABLE_NAME: 'EMPLOYEES',
          COLUMN_NAME: 'EMPLOYEE_ID',
          DATA_TYPE: 'NUMBER(6,0)',
          NULLABLE: 'N',
          DATA_DEFAULT: null
        },
        {
          OWNER: 'HR',
          TABLE_NAME: 'EMPLOYEES',
          COLUMN_NAME: 'DEPARTMENT_ID',
          DATA_TYPE: 'NUMBER(4,0)',
          NULLABLE: 'Y',
          DATA_DEFAULT: null
        }
      ],
      constraints: [
        {
          OWNER: 'HR',
          TABLE_NAME: 'EMPLOYEES',
          CONSTRAINT_NAME: 'EMP_EMP_ID_PK',
          CONSTRAINT_TYPE: 'P',
          COLUMN_NAME: 'EMPLOYEE_ID',
          R_OWNER: null,
          R_TABLE_NAME: null,
          R_COLUMN_NAME: null,
          DELETE_RULE: null
        },
        {
          OWNER: 'HR',
          TABLE_NAME: 'EMPLOYEES',
          CONSTRAINT_NAME: 'EMP_DEPT_FK',
          CONSTRAINT_TYPE: 'R',
          COLUMN_NAME: 'DEPARTMENT_ID',
          R_OWNER: 'HR',
          R_TABLE_NAME: 'DEPARTMENTS',
          R_COLUMN_NAME: 'DEPARTMENT_ID',
          DELETE_RULE: 'NO ACTION'
        }
      ],
      indexes: [
        {
          OWNER: 'HR',
          TABLE_NAME: 'EMPLOYEES',
          INDEX_NAME: 'EMP_DEPT_IX',
          UNIQUENESS: 'NONUNIQUE',
          COLUMN_NAME: 'DEPARTMENT_ID'
        }
      ],
      objects: [
        { OWNER: 'HR', OBJECT_NAME: 'EMP_PKG', OBJECT_TYPE: 'PACKAGE' },
        { OWNER: 'HR', OBJECT_NAME: 'SECURE_DML', OBJECT_TYPE: 'PROCEDURE' }
      ],
      triggers: [
        {
          OWNER: 'HR',
          TRIGGER_NAME: 'UPDATE_JOB_HISTORY',
          TABLE_NAME: 'EMPLOYEES',
          TRIGGER_TYPE: 'AFTER EACH ROW',
          TRIGGERING_EVENT: 'UPDATE'
        }
      ]
    })

    expect(snapshot.engine).toBe('oracle')
    const hr = snapshot.schemas.find((s) => s.name === 'HR')
    expect(hr).toBeDefined()
    const emp = hr!.tables.find((t) => t.name === 'EMPLOYEES')
    expect(emp?.primaryKeys).toEqual(['EMPLOYEE_ID'])
    expect(emp?.foreignKeys).toEqual([
      expect.objectContaining({
        name: 'EMP_DEPT_FK',
        column: 'DEPARTMENT_ID',
        referencedTable: 'DEPARTMENTS',
        referencedColumn: 'DEPARTMENT_ID'
      })
    ])
    expect(emp?.indexes).toEqual([
      expect.objectContaining({ name: 'EMP_DEPT_IX', columns: ['DEPARTMENT_ID'], isUnique: false })
    ])
    expect(hr!.views.some((v) => v.name === 'EMP_DETAILS_VIEW')).toBe(true)
    expect(hr!.routines.map((r) => `${r.kind}:${r.name}`)).toEqual([
      'package:EMP_PKG',
      'procedure:SECURE_DML'
    ])
    expect(hr!.triggers[0]?.name).toBe('UPDATE_JOB_HISTORY')
  })

  it('maps MySQL/MariaDB INFORMATION_SCHEMA rows and MSSQL sys.* rows cleanly', () => {
    const mySnap = mapMysqlCatalogRows('conn-my-1', 'mariadb', 'erp', {
      tables: [{ TABLE_SCHEMA: 'erp', TABLE_NAME: 'orders', TABLE_TYPE: 'BASE TABLE', TABLE_ROWS: 42 }],
      columns: [
        {
          TABLE_SCHEMA: 'erp',
          TABLE_NAME: 'orders',
          COLUMN_NAME: 'id',
          COLUMN_TYPE: 'bigint unsigned',
          IS_NULLABLE: 'NO',
          COLUMN_DEFAULT: null,
          COLUMN_KEY: 'PRI'
        }
      ],
      fks: [
        {
          TABLE_SCHEMA: 'erp',
          TABLE_NAME: 'orders',
          CONSTRAINT_NAME: 'fk_orders_cust',
          COLUMN_NAME: 'customer_id',
          REFERENCED_TABLE_SCHEMA: 'erp',
          REFERENCED_TABLE_NAME: 'customers',
          REFERENCED_COLUMN_NAME: 'id'
        }
      ],
      indexes: [
        {
          TABLE_SCHEMA: 'erp',
          TABLE_NAME: 'orders',
          INDEX_NAME: 'PRIMARY',
          NON_UNIQUE: 0,
          COLUMN_NAME: 'id'
        }
      ],
      routines: [
        {
          ROUTINE_SCHEMA: 'erp',
          ROUTINE_NAME: 'calc_total',
          ROUTINE_TYPE: 'FUNCTION',
          DATA_TYPE: 'decimal'
        }
      ]
    })
    expect(mySnap.engine).toBe('mariadb')
    expect(mySnap.schemas[0]?.tables[0]?.primaryKeys).toEqual(['id'])
    expect(mySnap.schemas[0]?.routines[0]?.name).toBe('calc_total')

    const msSnap = mapMssqlCatalogRows('conn-ms-1', 'master', {
      tables: [{ schema_name: 'dbo', table_name: 'invoices', kind: 'table' }],
      columns: [
        {
          schema_name: 'dbo',
          table_name: 'invoices',
          column_name: 'invoice_id',
          data_type: 'bigint',
          is_nullable: false,
          default_value: null,
          is_pk: true
        }
      ],
      fks: [],
      indexes: [
        {
          schema_name: 'dbo',
          table_name: 'invoices',
          index_name: 'PK_invoices',
          is_unique: true,
          is_primary_key: true,
          column_name: 'invoice_id'
        }
      ],
      routines: [{ schema_name: 'dbo', routine_name: 'usp_close_month', kind: 'procedure' }]
    })
    expect(msSnap.engine).toBe('mssql')
    expect(msSnap.schemas[0]?.tables[0]?.primaryKeys).toEqual(['invoice_id'])
    expect(msSnap.schemas[0]?.routines[0]?.kind).toBe('procedure')
  })

  it('redacts secrets when testConnection fails against unreachable endpoints', async () => {
    const oraRes = await oracleAdapter.testConnection({
      id: 'c1',
      engine: 'oracle',
      config: { host: '127.0.0.1', port: 19999, serviceName: 'ORCL', username: 'sys' },
      readOnly: true,
      secret: 'TopSecretOra!9'
    })
    expect(oraRes.ok).toBe(false)
    expect(oraRes.error).not.toContain('TopSecretOra!9')

    const myRes = await mysqlAdapter.testConnection({
      id: 'c2',
      engine: 'mysql',
      config: { host: '127.0.0.1', port: 19998, database: 'app', username: 'root' },
      readOnly: true,
      secret: 'TopSecretMy!9'
    })
    expect(myRes.ok).toBe(false)
    expect(myRes.error).not.toContain('TopSecretMy!9')

    const msRes = await mssqlAdapter.testConnection({
      id: 'c3',
      engine: 'mssql',
      config: { host: '127.0.0.1', port: 19997, database: 'master', username: 'sa' },
      readOnly: true,
      secret: 'TopSecretMs!9'
    })
    expect(msRes.ok).toBe(false)
    expect(msRes.error).not.toContain('TopSecretMs!9')
  })
})
