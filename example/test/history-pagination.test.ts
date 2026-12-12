import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { it, vi } from 'vitest'
import { readHistory, readHistoryPage, saveMediaExchange, saveMessage } from '../src/server/history'

it('pages newest history first without splitting generated artifacts or mixing sessions', () => {
  const directory = mkdtempSync(join(tmpdir(), 'example-history-pages-'))
  vi.stubEnv('CHAT_DB_PATH', join(directory, 'chat.sqlite'))
  try {
    saveMessage('one', { id: 'earliest', role: 'user', content: 'Earlier question' })
    saveMessage('other', { id: 'other', role: 'user', content: 'Other session' })
    saveMediaExchange('one', { id: 'prompt', role: 'user', content: 'Generate images' }, {
      id: 'image-1',
      role: 'assistant',
      content: '',
      image: 'one.png',
    }, {
      id: 'image-2',
      role: 'assistant',
      content: '',
      image: 'two.png',
    })
    saveMessage('one', { id: 'latest', role: 'user', content: 'New question' })

    const first = readHistoryPage('one', undefined, 2)
    assert.deepEqual(first.messages.map(message => message.id), [
      'prompt',
      'image-1',
      'image-2',
      'latest',
    ])
    assert.ok(!('publicMediaUrls' in first))
    assert.ok(first.before)
    saveMessage('one', { id: 'new', role: 'assistant', content: 'New response' })
    const second = readHistoryPage('one', first.before, 2)
    assert.deepEqual(second.messages.map(message => message.id), ['earliest'])
    assert.equal(second.before, null)
    assert.deepEqual(readHistory('one').map(message => message.id), [
      'earliest',
      'prompt',
      'image-1',
      'image-2',
      'latest',
      'new',
    ])
  }
  finally {
    vi.unstubAllEnvs()
    rmSync(directory, { recursive: true, force: true })
  }
})
