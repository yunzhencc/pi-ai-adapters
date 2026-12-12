import type { ModelProviderConnection, ModelProviderId } from '../shared/model/model-provider-config'
import { Buffer } from 'node:buffer'
import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto'
import { mkdirSync, readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { z } from 'zod'
import { modelProviderDefinitions } from '../shared/model/model-provider-config'
import { readOrCreateConfigKey } from './config-key'
import { chatDatabasePath } from './history'

const providerSchema = z.enum(['qiniu', 'volcengine'] as const satisfies readonly ModelProviderId[])
const configSchema = z.object({
  provider: providerSchema.default('qiniu'),
  displayName: z.string().trim().max(80),
  baseUrl: z.string().trim().max(500).refine((value) => {
    const url = URL.parse(value)
    return url?.protocol === 'https:' && !url.username && !url.password && !url.search && !url.hash
  }),
  apiKey: z.string().trim().max(4096),
})

function withDatabase<Value>(operation: (database: DatabaseSync, directory: string) => Value): Value {
  const directory = dirname(chatDatabasePath())
  mkdirSync(directory, { recursive: true, mode: 0o700 })
  const database = new DatabaseSync(join(directory, 'model-provider-configs.sqlite'))
  try {
    database.exec(`
      PRAGMA busy_timeout = 5000;
      CREATE TABLE IF NOT EXISTS model_provider_configs (
        provider TEXT PRIMARY KEY,
        displayName TEXT NOT NULL,
        baseUrl TEXT NOT NULL,
        apiKey TEXT NOT NULL
      );
    `)
    return operation(database, directory)
  }
  finally {
    database.close()
  }
}

function publicConnection(database: DatabaseSync, provider: ModelProviderId): ModelProviderConnection {
  const row = database.prepare(`
    SELECT displayName, baseUrl, apiKey <> '' AS hasApiKey
    FROM model_provider_configs WHERE provider = ?
  `).get(provider)
  return {
    provider,
    displayName: String(row?.displayName ?? ''),
    baseUrl: String(row?.baseUrl ?? modelProviderDefinitions[provider].baseUrl),
    saved: Boolean(row),
    hasApiKey: Boolean(row?.hasApiKey),
  }
}

function encryptKey(directory: string, provider: ModelProviderId, apiKey: string): string {
  const nonce = randomBytes(12)
  const cipher = createCipheriv('aes-256-gcm', readOrCreateConfigKey(join(directory, '.model-provider-config.key')), nonce)
  cipher.setAAD(Buffer.from(provider))
  const ciphertext = Buffer.concat([
    cipher.update(apiKey, 'utf8'),
    cipher.final(),
  ])
  return Buffer.concat([
    nonce,
    cipher.getAuthTag(),
    ciphertext,
  ]).toString('base64')
}

export function readModelProviderCredentials(provider: ModelProviderId): { apiKey: string, baseUrl: string } | undefined {
  return withDatabase((database, directory) => {
    const row = database.prepare(`
      SELECT baseUrl, apiKey FROM model_provider_configs WHERE provider = ? AND apiKey <> ''
    `).get(provider)
    if (!row)
      return undefined

    const encrypted = Buffer.from(String(row.apiKey), 'base64')
    const key = readFileSync(join(directory, '.model-provider-config.key'))
    const decipher = createDecipheriv('aes-256-gcm', key, encrypted.subarray(0, 12))
    decipher.setAAD(Buffer.from(provider))
    decipher.setAuthTag(encrypted.subarray(12, 28))
    const apiKey = Buffer.concat([
      decipher.update(encrypted.subarray(28)),
      decipher.final(),
    ]).toString('utf8')
    return {
      apiKey,
      baseUrl: String(row.baseUrl),
    }
  })
}

function json(data: object, status = 200): Response {
  return Response.json(data, {
    status,
    headers: { 'Cache-Control': 'no-store' },
  })
}

export async function modelProviderConfigRequest(request: Request): Promise<Response> {
  try {
    if (request.method === 'GET') {
      return withDatabase(database => json({
        connections: providerSchema.options.map(provider => publicConnection(database, provider)),
      }))
    }

    const input = configSchema.safeParse(await request.json().catch(() => null))
    if (!input.success)
      return json({ error: '请检查供应商名称、HTTPS API 地址和 API Key。' }, 400)

    const { provider, displayName, baseUrl, apiKey } = input.data
    return withDatabase((database, directory) => {
      if (apiKey) {
        database.prepare(`
          INSERT INTO model_provider_configs (provider, displayName, baseUrl, apiKey)
          VALUES (?, ?, ?, ?)
          ON CONFLICT(provider) DO UPDATE SET
            displayName = excluded.displayName, baseUrl = excluded.baseUrl, apiKey = excluded.apiKey
        `).run(provider, displayName, baseUrl, encryptKey(directory, provider, apiKey))
      }
      else {
        const result = database.prepare(`
          UPDATE model_provider_configs SET displayName = ?, baseUrl = ? WHERE provider = ?
        `).run(displayName, baseUrl, provider)
        if (!result.changes)
          return json({ error: '请输入 API Key。' }, 400)
      }
      return json({
        connection: publicConnection(database, provider),
      })
    })
  }
  catch {
    return json({ error: '无法读取或保存模型供应商配置。' }, 500)
  }
}
