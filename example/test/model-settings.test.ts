import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { expect, it, vi } from 'vitest'
import { applyModelSettings, modelSettingsRequest } from '../src/server/model-settings'

it('stores model order and enablement by provider and ID and keeps newly added models enabled', async () => {
  const directory = mkdtempSync(join(tmpdir(), 'model-settings-'))
  vi.stubEnv('CHAT_DB_PATH', join(directory, 'chat.sqlite'))
  try {
    const modelink = { provider: 'qiniu-volcengine', modelId: 'seedream', name: 'Seedream' }
    const volcengine = { ...modelink, provider: 'volcengine' }
    const video = { provider: 'qiniu-queue', modelId: 'wan', name: 'Wan' }
    const catalog = {
      image: [modelink, volcengine],
      video: [video],
    }
    const request = (models: unknown) => modelSettingsRequest(new Request('http://localhost/api/model-settings', {
      method: 'PUT',
      body: JSON.stringify({ kind: 'image', models }),
    }), catalog)

    expect((await request([
      { ...volcengine, enabled: false },
      { ...volcengine, enabled: true },
    ])).status).toBe(409)

    const updated = [
      { ...volcengine, enabled: false },
      { ...modelink, enabled: true },
    ]
    const response = await request(updated)
    expect(response.status).toBe(200)
    expect(await response.json()).toEqual({
      image: updated,
      video: [
        { ...video, enabled: true },
      ],
    })

    const newlyAdded = { provider: 'qiniu-queue', modelId: 'nano-banana', name: 'Nano Banana' }
    expect(applyModelSettings('image', [...catalog.image, newlyAdded])).toEqual([
      ...updated,
      { ...newlyAdded, enabled: true },
    ])
    expect(applyModelSettings('image', [modelink])).toEqual([
      { ...modelink, enabled: true },
    ])
  }
  finally {
    vi.unstubAllEnvs()
    rmSync(directory, { recursive: true, force: true })
  }
})

it('migrates the stored provider ID while preserving model order and enablement', () => {
  const directory = mkdtempSync(join(tmpdir(), 'model-settings-migration-'))
  vi.stubEnv('CHAT_DB_PATH', join(directory, 'chat.sqlite'))
  const database = new DatabaseSync(join(directory, 'model-settings.sqlite'))
  try {
    const ark = { provider: 'volcengine', modelId: 'seedream', enabled: true }
    const qiniu = { provider: 'qiniu-volcengine', modelId: 'seedream', enabled: false }
    database.exec('CREATE TABLE model_settings (kind TEXT PRIMARY KEY, settings TEXT NOT NULL)')
    database.prepare('INSERT INTO model_settings VALUES (\'image\', ?)').run(JSON.stringify([
      ark,
      { ...qiniu, provider: 'modelink-volcengine' },
    ]))

    const catalog = [
      { ...qiniu, name: 'Seedream' },
      { ...ark, name: 'Seedream' },
    ]
    expect(applyModelSettings('image', catalog)).toEqual([...catalog].reverse())
    const row = database.prepare('SELECT settings FROM model_settings WHERE kind = \'image\'').get()
    expect(JSON.parse(String(row?.settings))).toEqual([ark, qiniu])
  }
  finally {
    database.close()
    vi.unstubAllEnvs()
    rmSync(directory, { recursive: true, force: true })
  }
})
