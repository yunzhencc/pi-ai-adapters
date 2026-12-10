import assert from 'node:assert/strict'
import { Buffer } from 'node:buffer'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { it, vi } from 'vitest'
import { readGenerations, readHistory, readSessionMode } from '../example/src/server/history'
import { generateMedia, resolveReferences, serveMedia, uploadReference } from '../example/src/server/media'

const { generateImages } = vi.hoisted(() => ({
  generateImages: vi.fn(),
}))
vi.mock(import('pi-ai-adapters/qiniu'), async importOriginal => ({
  ...await importOriginal(),
  createQiniuImageClient: () => ({ generateImages }),
}))

function upload(image: Blob, query = 'sessionId=owner'): Promise<Response> {
  const form = new FormData()
  form.append('file', image, 'reference.png')
  return uploadReference(new Request(`http://localhost/api/uploads?${query}`, { method: 'POST', body: form }))
}

it('validates uploads and resolves the stored bytes only in the uploading session', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'example-uploads-'))
  vi.stubEnv('CHAT_DB_PATH', join(dir, 'chat.sqlite'))
  vi.stubEnv('QINIU_API_KEY', 'test-key')
  const png = 'iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAIAAAD91JpzAAAACXBIWXMAAAPoAAAD6AG1e1JrAAAAE0lEQVQImWP4z8DwnwGM/zMwAAAf7gP9qS/A4gAAAABJRU5ErkJggg=='
  try {
    const disguised = new Blob(['<svg/>'], { type: 'image/png' })
    assert.equal((await upload(disguised)).status, 415)
    assert.equal((await upload(disguised, 'sessionId=../bad')).status, 400)
    assert.equal((await upload(new Blob([
      Buffer.from(png, 'base64'),
      new Uint8Array(20 * 1024 * 1024),
    ]))).status, 413)
    const gif = Buffer.from('R0lGODlhAQABAAAAACwAAAAAAQABAAA=', 'base64')
    assert.equal((await upload(new Blob([gif]), 'sessionId=owner&mode=video')).status, 415)

    const uploaded = await upload(new Blob([
      Buffer.from(png, 'base64'),
    ]))
    assert.equal(uploaded.status, 200)
    const { file } = await uploaded.json()
    assert.match(file, /^[a-f0-9-]{36}\.png$/)
    const header = Buffer.from(png, 'base64')
    const limit = 20 * 1024 * 1024
    const largeUpload = await upload(new Blob([
      header,
      new Uint8Array(limit - header.length),
    ]))
    assert.equal(largeUpload.status, 200)
    const { file: largeFile } = await largeUpload.json()
    const references = await resolveReferences('owner', [file, largeFile])
    assert.deepEqual(references.map(reference => Buffer.byteLength(reference.data, 'base64')), [header.length, limit])
    assert.deepEqual(readHistory('owner'), [])
    assert.equal(readSessionMode('owner'), null)
    const preview = await serveMedia(new Request(`http://localhost/api/images?file=${file}`))
    assert.equal(preview.headers.get('content-type'), 'image/png')
    assert.equal(Buffer.from(await preview.arrayBuffer()).toString('base64'), png)

    for (const variant of ['chip', 'preview']) {
      const request = () => new Request(`http://localhost/api/images?file=${file}&variant=${variant}`)
      const thumbnail = await serveMedia(request())
      assert.equal(thumbnail.status, 200)
      assert.equal(thumbnail.headers.get('content-type'), 'image/webp')
      const bytes = Buffer.from(await thumbnail.arrayBuffer())
      assert.equal(bytes.toString('ascii', 8, 12), 'WEBP')
      assert.deepEqual(readFileSync(join(dir, 'images', `${file}.${variant}.webp`)), bytes)
      assert.deepEqual(Buffer.from(await (await serveMedia(request())).arrayBuffer()), bytes)
    }

    const prompt = 'Draw 图片1 again'
    const generate = (id: string, offset = 5) => generateMedia(new Request(`http://localhost/api/images?sessionId=${id}`, {
      method: 'POST',
      body: JSON.stringify({
        prompt,
        references: [file],
        referencePositions: [
          { offset, referenceIndex: 0 },
        ],
      }),
    }))
    assert.equal((await generate('stranger')).status, 400)
    assert.equal((await generate('owner', 4)).status, 400)
    assert.equal(generateImages.mock.calls.length, 0)
    generateImages.mockResolvedValueOnce({
      stopReason: 'stop',
      output: [
        { type: 'image', mimeType: 'image/png', data: png },
      ],
    })
    const generated = await generate('owner')
    assert.equal(generated.status, 200)
    const { user } = await generated.json()
    assert.deepEqual(readGenerations('owner')[user.id].input.referencePositions, [
      { offset: 5, referenceIndex: 0 },
    ])
    assert.equal(generateImages.mock.lastCall?.[0].prompt, prompt)
    assert.deepEqual(generateImages.mock.lastCall?.[0].references, [
      { data: png, mimeType: 'image/png' },
    ])
  }
  finally {
    vi.unstubAllEnvs()
    rmSync(dir, { recursive: true, force: true })
  }
})
