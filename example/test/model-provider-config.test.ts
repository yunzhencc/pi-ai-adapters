import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { expect, it, vi } from 'vitest'
import { modelProviderConfigRequest } from '../src/server/model-provider-config'

function request(values?: { displayName: string, baseUrl: string, apiKey: string }): Promise<Response> {
  return modelProviderConfigRequest(new Request('http://localhost/api/model-provider-config', values && {
    method: 'PUT',
    body: JSON.stringify(values),
  }))
}

it('saves provider settings without exposing keys and retains an existing key on blank updates', async () => {
  const directory = mkdtempSync(join(tmpdir(), 'model-provider-config-'))
  vi.stubEnv('CHAT_DB_PATH', join(directory, 'chat.sqlite'))
  const baseUrl = 'https://api.qnaigc.com/v1'
  const apiKey = 'test-model-provider-secret'
  try {
    expect(await (await request()).json()).toEqual({
      connection: { displayName: '', baseUrl, saved: false, hasApiKey: false },
    })
    expect((await request({ displayName: '', baseUrl, apiKey: '' })).status).toBe(400)
    expect((await request({ displayName: '', baseUrl: 'http://localhost', apiKey })).status).toBe(400)

    const saved = await request({ displayName: '七牛云', baseUrl, apiKey })
    expect(saved.status).toBe(200)
    expect(await saved.json()).toEqual({
      connection: { displayName: '七牛云', baseUrl, saved: true, hasApiKey: true },
    })

    const databasePath = join(directory, 'model-provider-configs.sqlite')
    const database = new DatabaseSync(databasePath, { readOnly: true })
    try {
      const readKey = () => database.prepare('SELECT apiKey FROM model_provider_configs').get()?.apiKey
      const originalKey = readKey()
      expect(originalKey).toBeTruthy()
      expect(readFileSync(databasePath).includes(apiKey)).toBe(false)

      const edited = await request({ displayName: 'Modelink', baseUrl, apiKey: '' })
      expect(edited.status).toBe(200)
      expect(readKey()).toBe(originalKey)
      expect(await (await request()).json()).toEqual({
        connection: { displayName: 'Modelink', baseUrl, saved: true, hasApiKey: true },
      })

      expect((await request({ displayName: 'Modelink', baseUrl, apiKey: 'replacement-key' })).status).toBe(200)
      expect(readKey()).not.toBe(originalKey)
      expect(readFileSync(databasePath).includes('replacement-key')).toBe(false)
    }
    finally {
      database.close()
    }
  }
  finally {
    vi.unstubAllEnvs()
    rmSync(directory, { recursive: true, force: true })
  }
})
