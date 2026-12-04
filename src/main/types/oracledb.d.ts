declare module 'oracledb' {
  export interface Connection {
    execute<T = Record<string, unknown>>(
      sql: string,
      bindParams?: unknown,
      options?: Record<string, unknown>
    ): Promise<{
      rows?: T[]
      metaData?: Array<{ name: string }>
      rowsAffected?: number
    }>
    close(): Promise<void>
    break(): Promise<void>
  }

  export const OUT_FORMAT_OBJECT: number
  export type BindParameters = unknown
  export function initOracleClient(options?: { libDir?: string }): void
  export function getConnection(config: {
    user?: string
    password?: string
    connectString?: string
    connectTimeout?: number
  }): Promise<Connection>

  const oracledb: {
    OUT_FORMAT_OBJECT: number
    initOracleClient: typeof initOracleClient
    getConnection: typeof getConnection
  }
  export default oracledb
}
