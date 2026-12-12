import { Buffer } from 'node:buffer'
import { createCipheriv, randomBytes } from 'node:crypto'
import { mkdirSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { z } from 'zod'
import { readOrCreateConfigKey } from './config-key'
import { chatDatabasePath } from './history'

const defaultBaseUrl = 'https://api.qnaigc.com/v1'
const configSchema = z.object({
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

function publicConnection(database: DatabaseSync) {
  const row = database.prepare(`
    SELECT displayName, baseUrl, apiKey <> '' AS hasApiKey
    FROM model_provider_configs WHERE provider = 'qiniu'
  `).get()
  return {
    displayName: String(row?.displayName ?? ''),
    baseUrl: String(row?.baseUrl ?? defaultBaseUrl),
    saved: Boolean(row),
    hasApiKey: Boolean(row?.hasApiKey),
  }
}

function encryptKey(directory: string, apiKey: string): string {
  const nonce = randomBytes(12)
  const cipher = createCipheriv('aes-256-gcm', readOrCreateConfigKey(join(directory, '.model-provider-config.key')), nonce)
  cipher.setAAD(Buffer.from('qiniu'))
  const ciphertext = Buffer.concat([cipher.update(apiKey, 'utf8'), cipher.final()])
  return Buffer.concat([nonce, cipher.getAuthTag(), ciphertext]).toString('base64')
}

function json(data: object, status = 200): Response {
  return Response.json(data, { status, headers: { 'Cache-Control': 'no-store' } })
}

export async function modelProviderConfigRequest(request: Request): Promise<Response> {
  try {
    if (request.method === 'GET')
      return withDatabase(database => json({ connection: publicConnection(database) }))

    const input = configSchema.safeParse(await request.json().catch(() => null))
    if (!input.success)
      return json({ error: '请检查供应商名称、HTTPS API 地址和 API Key。' }, 400)

    const { displayName, baseUrl, apiKey } = input.data
    return withDatabase((database, directory) => {
      if (apiKey) {
        database.prepare(`
          INSERT INTO model_provider_configs (provider, displayName, baseUrl, apiKey)
          VALUES ('qiniu', ?, ?, ?)
          ON CONFLICT(provider) DO UPDATE SET
            displayName = excluded.displayName, baseUrl = excluded.baseUrl, apiKey = excluded.apiKey
        `).run(displayName, baseUrl, encryptKey(directory, apiKey))
      }
      else {
        const result = database.prepare(`
          UPDATE model_provider_configs SET displayName = ?, baseUrl = ? WHERE provider = 'qiniu'
        `).run(displayName, baseUrl)
        if (!result.changes)
          return json({ error: '请输入 API Key。' }, 400)
      }
      return json({ connection: publicConnection(database) })
    })
  }
  catch {
    return json({ error: '无法读取或保存模型供应商配置。' }, 500)
  }
}
