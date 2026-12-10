import type { VideoSettings } from '../example/src/video-settings'
import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { it, vi } from 'vitest'
import { readHistory, saveMediaExchange } from '../example/src/server/history'
import { generateMedia, serveMedia } from '../example/src/server/media'
import { normalizeVideoSettings } from '../example/src/video-settings'

const { createVideoClient, submit, waitForResult } = vi.hoisted(() => ({
  createVideoClient: vi.fn(),
  submit: vi.fn(),
  waitForResult: vi.fn(),
}))

vi.mock(import('pi-ai-adapters/qiniu'), async importOriginal => ({
  ...await importOriginal(),
  createQiniuVideoClient: createVideoClient,
}))

it('keeps supported video choices and resets unsupported ones on model change', () => {
  const settings = normalizeVideoSettings('alibaba/wan-3.0', {
    aspectRatio: '21:9',
    resolution: '1080P',
    duration: 12,
    audio: false,
    count: 2,
  })
  assert.deepEqual(normalizeVideoSettings('kling-v2-6', settings), {
    aspectRatio: '16:9',
    duration: 5,
    audio: false,
    count: 2,
  })
  assert.deepEqual(normalizeVideoSettings('kling-v2-5-turbo', settings), { aspectRatio: '16:9', duration: 5, count: 2 })
})

it('retries video downloads and serves the saved MP4 with byte ranges', async () => {
  const directory = mkdtempSync(join(tmpdir(), 'chat-videos-'))
  vi.stubEnv('CHAT_DB_PATH', join(directory, 'chat.sqlite'))
  vi.stubEnv('QINIU_API_KEY', 'test-key')
  const mp4 = new Uint8Array([
    0,
    0,
    0,
    12,
    102,
    116,
    121,
    112,
    105,
    115,
    111,
    109,
  ])
  const fetch = vi.fn()
    .mockResolvedValueOnce(new Response('Invalid video'))
    .mockResolvedValueOnce(new Response(new ReadableStream({
      start(controller) {
        controller.enqueue(mp4.slice(0, 6))
        controller.enqueue(mp4.slice(6))
        controller.close()
      },
    })))
  vi.stubGlobal('fetch', fetch)
  createVideoClient.mockReturnValue({ submit, waitForResult })
  submit.mockResolvedValue({ requestId: 'job-1' })
  waitForResult.mockResolvedValue({ url: 'https://aitoken-video.qnaigc.com/clip.mp4?token=signed' })
  const request = (model?: string, settings?: Partial<VideoSettings>, references?: string[]): Request => new Request('http://localhost/api/videos?sessionId=first', {
    method: 'POST',
    body: JSON.stringify({
      prompt: 'A river in motion',
      model,
      settings,
      references,
    }),
  })
  try {
    assert.equal((await generateMedia(request('kling-v2-6', { resolution: '1080P' }), 'video')).status, 400)
    assert.equal(submit.mock.calls.length, 0)
    assert.equal((await generateMedia(request(undefined, {
      aspectRatio: '21:9',
      resolution: '1080P',
      duration: 12,
      audio: false,
    }), 'video')).status, 502)
    assert.deepEqual(submit.mock.lastCall?.[0], {
      type: 'text',
      prompt: 'A river in motion',
      aspectRatio: '21:9',
      resolution: '1080P',
      duration: 12,
      audio: false,
    })
    assert.deepEqual(readHistory('first'), [])
    assert.equal(createVideoClient.mock.lastCall?.[0].model, 'alibaba/wan-3.0-prime')
    assert.deepEqual(readdirSync(join(directory, 'videos')), [])

    const response = await generateMedia(request('kling-v2-6', {
      aspectRatio: '9:16',
      duration: 10,
      audio: false,
      count: 2,
    }), 'video')
    assert.equal(createVideoClient.mock.lastCall?.[0].model, 'kling-v2-6')
    assert.equal(response.status, 200)
    const { user, assistant, warning } = await response.json()
    assert.equal(warning, '已生成 1/2 段视频，其余生成失败。')
    assert.equal(submit.mock.calls.length, 3)
    assert.equal(user.content, 'A river in motion')
    assert.deepEqual(readHistory('first'), [user, assistant])
    assert.deepEqual(readHistory('other'), [])
    assert.deepEqual(submit.mock.lastCall?.[0], {
      type: 'text',
      prompt: 'A river in motion',
      duration: 10,
      aspectRatio: '9:16',
      generateAudio: false,
    })
    const url = `http://localhost/api/videos?file=${assistant.video}`
    const full = await serveMedia(new Request(url), 'video')
    assert.equal(full.headers.get('content-type'), 'video/mp4')
    assert.deepEqual(new Uint8Array(await full.arrayBuffer()), mp4)

    const range = await serveMedia(new Request(url, {
      headers: { Range: 'bytes=4-7' },
    }), 'video')
    assert.equal(range.status, 206)
    assert.equal(range.headers.get('content-range'), 'bytes 4-7/12')
    assert.deepEqual(new Uint8Array(await range.arrayBuffer()), mp4.slice(4, 8))
    assert.equal((await serveMedia(new Request(url, {
      headers: { Range: 'bytes=12-' },
    }), 'video')).status, 416)

    waitForResult.mockResolvedValueOnce({ url: 'http://127.0.0.1/clip.mp4' })
    assert.equal((await generateMedia(request(), 'video')).status, 502)
    assert.equal(fetch.mock.calls.length, 3)

    const reference = '12345678-1234-1234-1234-123456789abc.png'
    const png = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aVyQAAAAASUVORK5CYII='
    mkdirSync(join(directory, 'images'))
    writeFileSync(join(directory, 'images', reference), png, 'base64')
    saveMediaExchange('first', { id: 'ref-prompt', role: 'user', content: 'Reference' }, {
      id: 'ref-output',
      role: 'assistant',
      content: '',
      image: reference,
    })
    const beforeReferences = submit.mock.calls.length
    assert.equal((await generateMedia(request('kling-v2-6', undefined, [reference]), 'video')).status, 400)
    assert.equal(submit.mock.calls.length, beforeReferences)
    fetch.mockResolvedValueOnce(new Response(mp4))
    assert.equal((await generateMedia(request('alibaba/wan-3.0-prime', undefined, [reference]), 'video')).status, 200)
    assert.equal(submit.mock.lastCall?.[0].type, 'reference')
    assert.deepEqual(submit.mock.lastCall?.[0].media, [
      { type: 'reference_image', url: `data:image/png;base64,${png}` },
    ])
  }
  finally {
    vi.unstubAllGlobals()
    vi.unstubAllEnvs()
    rmSync(directory, { recursive: true, force: true })
  }
})
