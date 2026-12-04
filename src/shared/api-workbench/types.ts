export type HttpMethod = 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE' | 'HEAD' | 'OPTIONS'

export type AuthMode =
  | 'inherit'
  | 'none'
  | 'bearer'
  | 'basic'
  | 'apikey'
  | 'oauth2'
  | 'jwt-hs256'

export interface ApiAuthConfig {
  mode: AuthMode
  token?: string
  tokenSecretRef?: string
  username?: string
  password?: string
  passwordSecretRef?: string
  apiKeyName?: string
  apiKeyValue?: string
  apiKeySecretRef?: string
  apiKeyIn?: 'header' | 'query'
  jwtSecret?: string
  jwtPayloadJson?: string
  oauth2TokenUrl?: string
  oauth2ClientId?: string
  oauth2ClientSecretRef?: string
  oauth2Scope?: string
}

export interface ApiKeyValuePair {
  key: string
  value: string
  enabled: boolean
  isSecret?: boolean
  secretRef?: string
}

export interface ApiRequestBody {
  mode: 'none' | 'json' | 'raw' | 'urlencoded' | 'formdata' | 'graphql'
  raw?: string
  rawLanguage?: 'json' | 'xml' | 'text' | 'graphql'
  formFields?: ApiKeyValuePair[]
  graphqlVariablesJson?: string
}

export interface ApiRequestSettings {
  timeoutMs?: number
  followRedirects?: boolean
  maxRedirects?: number
  rejectUnauthorized?: boolean
  caCertPath?: string
  clientCertPath?: string
  clientKeyPath?: string
  clientKeyPassphraseRef?: string
}

export interface ApiRequestSpec {
  id: string
  name: string
  folderId?: string | null
  method: HttpMethod
  url: string
  queryParams: ApiKeyValuePair[]
  headers: ApiKeyValuePair[]
  auth: ApiAuthConfig
  body: ApiRequestBody
  settings?: ApiRequestSettings
  preRequestScript?: string
  testScript?: string
}

export interface ApiFolderItem {
  id: string
  name: string
  parentFolderId?: string | null
  auth: ApiAuthConfig
}

export interface ApiCollectionItem {
  id: string
  name: string
  auth: ApiAuthConfig
  folders: ApiFolderItem[]
  requests: ApiRequestSpec[]
  linkedFolderPath?: string | null
}

export interface ApiEnvironmentVariable {
  key: string
  value: string
  isSecret: boolean
  secretRef?: string
  enabled: boolean
}

export interface ApiEnvironment {
  id: string
  name: string
  variables: ApiEnvironmentVariable[]
}

export interface ApiTimingBreakdown {
  totalMs: number
  ttfbMs: number
}

export interface ApiHttpResponse {
  requestRunId: string
  status: number
  statusText: string
  headers: Record<string, string>
  cookies: string[]
  contentType: string
  byteLength: number
  truncatedForInlinePreview: boolean
  previewText: string
  fullBodyArtifactId?: string
  timing: ApiTimingBreakdown
  testResults?: Array<{ name: string; passed: boolean; message?: string }>
  consoleLogs?: string[]
}
