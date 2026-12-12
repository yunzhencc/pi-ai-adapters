import type { ModelKind, ModelSetting, ModelSettings, ModelSettingsUpdate } from '@/shared/model/model-settings'
import { mkdirSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { z } from 'zod'
import { modelIdentityKey } from '@/shared/model/model-settings'
import { chatDatabasePath } from './history'

type Catalog = Record<ModelKind, readonly Omit<ModelSetting, 'enabled'>[]>

const settingsListSchema = z.array(z.object({
  provider: z.string().min(1),
  modelId: z.string().min(1),
  enabled: z.boolean(),
}))
const updateSchema = z.object({
  kind: z.enum(['image', 'video']),
  models: settingsListSchema,
})

function withDatabase<Result>(operation: (database: DatabaseSync) => Result): Result {
  const directory = dirname(chatDatabasePath())
  mkdirSync(directory, { recursive: true, mode: 0o700 })
  const database = new DatabaseSync(join(directory, 'model-settings.sqlite'))
  try {
    database.exec(`
      PRAGMA busy_timeout = 5000;
      CREATE TABLE IF NOT EXISTS model_settings (
        kind TEXT PRIMARY KEY,
        settings TEXT NOT NULL
      );
    `)
    migrateModelSettings(database)
    return operation(database)
  }
  finally {
    database.close()
  }
}

function migrateModelSettings(database: DatabaseSync): void {
  if (Number(database.prepare('PRAGMA user_version').get()?.user_version) >= 1)
    return

  database.exec('BEGIN IMMEDIATE')
  try {
    const update = database.prepare('UPDATE model_settings SET settings = ? WHERE kind = ?')
    for (const row of database.prepare('SELECT kind, settings FROM model_settings').all()) {
      if (!String(row.settings).includes('modelink-volcengine'))
        continue
      const settings = settingsListSchema.parse(JSON.parse(String(row.settings)))
      const renamed = settings.map(setting => setting.provider === 'modelink-volcengine'
        ? { ...setting, provider: 'qiniu-volcengine' }
        : setting)
      update.run(JSON.stringify(renamed), row.kind)
    }
    database.exec('PRAGMA user_version = 1; COMMIT')
  }
  catch (error) {
    database.exec('ROLLBACK')
    throw error
  }
}

function mergeSettings<Model extends Omit<ModelSetting, 'enabled'>>(
  database: DatabaseSync,
  kind: ModelKind,
  models: readonly Model[],
): (Model & { enabled: boolean })[] {
  const row = database.prepare('SELECT settings FROM model_settings WHERE kind = ?').get(kind)
  const settings = row
    ? settingsListSchema.parse(JSON.parse(String(row.settings)))
    : []
  const remaining = new Map(models.map(model => [
    modelIdentityKey(model),
    model,
  ]))
  const configured = settings.flatMap((setting) => {
    const key = modelIdentityKey(setting)
    const model = remaining.get(key)
    remaining.delete(key)
    return model
      ? [
          { ...model, enabled: setting.enabled },
        ]
      : []
  })
  return [
    ...configured,
    ...Array.from(remaining.values(), model => ({ ...model, enabled: true })),
  ]
}

export function applyModelSettings<Model extends Omit<ModelSetting, 'enabled'>>(kind: ModelKind, models: readonly Model[]): (Model & { enabled: boolean })[] {
  return withDatabase(database => mergeSettings(database, kind, models))
}

function readSettings(database: DatabaseSync, catalog: Catalog): ModelSettings {
  return {
    image: mergeSettings(database, 'image', catalog.image),
    video: mergeSettings(database, 'video', catalog.video),
  }
}

function matchesCatalog(update: ModelSettingsUpdate, catalog: Catalog): boolean {
  const expected = new Set(catalog[update.kind].map(modelIdentityKey))
  return update.models.length === expected.size && update.models.every(model => expected.delete(modelIdentityKey(model)))
}

function json(data: object, status = 200): Response {
  return Response.json(data, {
    status,
    headers: { 'Cache-Control': 'no-store' },
  })
}

export async function modelSettingsRequest(request: Request, catalog: Catalog): Promise<Response> {
  try {
    if (request.method === 'GET')
      return withDatabase(database => json(readSettings(database, catalog)))

    const input = updateSchema.safeParse(await request.json().catch(() => null))
    if (!input.success)
      return json({ error: '模型配置格式无效。' }, 400)
    if (!matchesCatalog(input.data, catalog))
      return json({ error: '模型目录已变更，请刷新后重试。' }, 409)

    const { kind, models } = input.data
    return withDatabase((database) => {
      database.prepare(`
        INSERT INTO model_settings (kind, settings) VALUES (?, ?)
        ON CONFLICT(kind) DO UPDATE SET settings = excluded.settings
      `).run(kind, JSON.stringify(models))
      return json(readSettings(database, catalog))
    })
  }
  catch {
    return json({ error: '无法读取或保存模型配置。' }, 500)
  }
}
