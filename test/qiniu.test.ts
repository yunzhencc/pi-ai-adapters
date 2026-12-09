import { Buffer } from 'node:buffer'
import { once } from 'node:events'
import { createServer } from 'node:http'
import { createModels } from '@earendil-works/pi-ai'
import { describe, expect, it, vi } from 'vitest'
import { createImageQueueClient, createQiniuImageProvider } from '../src/index.js'

const modelId = 'google/nano-banana-2.1'
const png = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAusB9Y9ZQmcAAAAASUVORK5CYII='

describe('qiniu image provider', () => {
  it.each([
    ['openai/gpt-image-2', '', '', 0.00674],
    [
      'openai/gpt-image-2.5',
      '-flare',
      '/flare',
      0.00674,
    ],
    [
      'openai/gpt-image-2.5',
      '-sunburst',
      '/sunburst',
      0.00674,
    ],
    [
      'openai/gpt-image-2.6',
      '-flare',
      '/flare',
      0.00674,
    ],
    [
      'openai/gpt-image-2.6',
      '-sunburst',
      '/sunburst',
      0.00674,
    ],
    [
      'fal-ai/gemini-3.1-flash-image-preview',
      '',
      '',
      undefined,
    ],
    [
      'google/nano-banana-2-lite',
      '',
      '',
      undefined,
    ],
  ])('routes %s%s generation and editing through the queue', async (family, suffix, variant, expectedCost) => {
    const models = createModels()
    models.setProvider(createQiniuImageProvider())
    const gpt = family.startsWith('openai/')
    const lite = family === 'google/nano-banana-2-lite'
    const dimensions = gpt
      ? {
          image_size: { width: 2048, height: 1152 },
        }
      : {
          aspect_ratio: '16:9',
          ...(lite
            ? {}
            : { resolution: '2K' }),
        }
    const model = models.getModelOfType('image', 'qiniu-queue', family + suffix)!
    const mediaUrl = 'https://aitoken-image.qnaigc.com/output.png'
    for (const edit of [false, true]) {
      const fetch = vi.fn<typeof globalThis.fetch>()
        .mockResolvedValueOnce(Response.json({ request_id: 'id' }))
        .mockResolvedValueOnce(Response.json({ status: 'COMPLETED' }))
        .mockResolvedValueOnce(Response.json({
          images: [
            { url: mediaUrl },
          ],
          usage: {
            input_tokens: 100,
            output_tokens: 200,
            total_tokens: 300,
            input_tokens_details: { text_tokens: 20, image_tokens: 80 },
            output_tokens_details: { image_tokens: 200 },
          },
        }))
        .mockResolvedValueOnce(new Response(Buffer.from(png, 'base64'), {
          headers: { 'content-type': 'image/png' },
        }))
      const result = await models.generateImages(model, {
        input: [
          { type: 'text', text: 'A red circle' },
          ...(edit
            ? [
                { type: 'image' as const, mimeType: 'image/png', data: png },
              ]
            : []),
        ],
      }, {
        apiKey: 'test-key',
        size: lite ? '1K' : '2K',
        aspectRatio: '16:9',
        fetch,
      })
      expect(result.usage?.cost.total?.toFixed(8)).toEqual(expectedCost?.toFixed(8))
      const operation = edit
        ? '/edit'
        : variant ? '/text-to-image' : ''
      const base = 'https://api.qnaigc.com/queue'
      expect(fetch.mock.calls.map(([url]) => String(url))).toEqual([
        `${base}/${family}${variant}${operation}`,
        `${base}/${family}/requests/id/status`,
        `${base}/${family}/requests/id`,
        mediaUrl,
      ])
      expect(JSON.parse(String(fetch.mock.calls[0][1]?.body))).toEqual({
        prompt: 'A red circle',
        num_images: 1,
        ...dimensions,
        ...(edit
          ? {
              image_urls: [`data:image/png;base64,${png}`],
            }
          : {}),
      })
      expect(result).toMatchObject({
        stopReason: 'stop',
        responseId: 'id',
        output: [
          { data: png },
        ],
      })
    }
  })

  it.each([false, true])('registers with Pi AI and completes a job with reference images = %s', async (edit) => {
    const requests: Array<{ method?: string, url?: string, auth?: string, body: string }> = []
    const server = createServer(async (req, res) => {
      const chunks: string[] = []
      for await (const chunk of req.setEncoding('utf8'))
        chunks.push(chunk)
      requests.push({
        method: req.method,
        url: req.url,
        auth: req.headers.authorization,
        body: chunks.join(''),
      })
      if (req.method === 'POST') {
        res.setHeader('content-type', 'application/json')
        res.end(JSON.stringify({ request_id: 'request-1' }))
      }
      else if (req.url?.endsWith('/status')) {
        const polls = requests.filter(request => request.url?.endsWith('/status')).length
        if (polls === 1)
          res.statusCode = 429
        res.end(JSON.stringify({
          status: polls < 3
            ? 'IN_PROGRESS'
            : 'COMPLETED',
        }))
      }
      else if (req.url === '/output.png') {
        res.setHeader('content-type', 'image/png')
        res.end(Buffer.from(png, 'base64'))
      }
      else {
        res.end(JSON.stringify({
          images: [
            { url: `http://${req.headers.host}/output.png` },
          ],
        }))
      }
    })
    server.listen(0, '127.0.0.1')
    await once(server, 'listening')
    const address = server.address()
    if (!address || typeof address === 'string')
      throw new Error('Expected an HTTP address')
    const baseUrl = `http://127.0.0.1:${address.port}/v1`
    try {
      const models = createModels()
      models.setProvider(createQiniuImageProvider({ baseUrl, pollIntervalMs: 1 }))
      const model = models.getModelOfType('image', 'qiniu-queue', modelId)!
      const output = await models.generateImages(model, {
        input: [
          { type: 'text', text: 'A red circle' },
          ...(edit
            ? [
                { type: 'image' as const, mimeType: 'image/png', data: png },
              ]
            : []),
        ],
      }, { apiKey: 'test-key', aspectRatio: '1:1', size: '2K' })
      expect(output).toMatchObject({
        stopReason: 'stop',
        responseId: 'request-1',
        output: [
          { type: 'image', mimeType: 'image/png', data: png },
        ],
      })
      expect(requests[0]).toMatchObject({ method: 'POST', url: `/queue/${modelId}${edit ? '/edit' : ''}`, auth: 'Bearer test-key' })
      expect(JSON.parse(requests[0].body)).toEqual({
        prompt: 'A red circle',
        num_images: 1,
        aspect_ratio: '1:1',
        resolution: '2K',
        ...(edit
          ? {
              image_urls: [`data:image/png;base64,${png}`],
            }
          : {}),
      })
      expect(requests.slice(1, 4).map(request => request.url)).toEqual(Array.from({ length: 3 }).fill(`/queue/${modelId}/requests/request-1/status`))
      expect(requests.at(-1)).toMatchObject({ url: '/output.png', auth: undefined })
      expect(requests.filter(request => request.method === 'POST')).toHaveLength(1)
    }
    finally {
      await new Promise<void>((resolve, reject) => server.close(error => error
        ? reject(error)
        : resolve()))
    }
  })

  it('returns an aborted result from the official entry point', async () => {
    const models = createModels()
    models.setProvider(createQiniuImageProvider({ pollIntervalMs: 1 }))
    const model = models.getModelOfType('image', 'qiniu-queue', modelId)!
    const controller = new AbortController()
    const fetch = vi.fn<typeof globalThis.fetch>().mockImplementation(async (_url, init) => {
      if (init?.method === 'POST')
        return Response.json({ request_id: 'request-1' })
      controller.abort()
      return Response.json({ status: 'IN_PROGRESS' })
    })
    const result = await models.generateImages(model, {
      input: [
        { type: 'text', text: 'A red circle' },
      ],
    }, { apiKey: 'test', signal: controller.signal, fetch })
    expect(result).toMatchObject({ stopReason: 'aborted', responseId: 'request-1', output: [] })
    expect(fetch).toHaveBeenCalledTimes(2)
  })
})

describe('shared queue protocol', () => {
  it('follows safe custom queue paths and can resume a serialized ticket without submitting again', async () => {
    const fetch = vi.fn<typeof globalThis.fetch>()
      .mockResolvedValueOnce(Response.json({ request_id: 'id', status_url: '/queue/special/status', response_url: '/queue/special/result' }))
      .mockResolvedValueOnce(Response.json({ status: 'COMPLETED' }))
      .mockResolvedValueOnce(Response.json({ images: [] }))
    const config = { baseUrl: 'https://queue.example/queue', fetch }
    const ticket = await createImageQueueClient(config).submit('org/model', { prompt: 'test' })
    const reopened = createImageQueueClient(config)
    expect(await reopened.result(JSON.parse(JSON.stringify(ticket)))).toEqual({ images: [] })
    expect(fetch.mock.calls.map(([url, init]) => [
      String(url),
      init?.method,
    ])).toEqual([
      ['https://queue.example/queue/org/model', 'POST'],
      ['https://queue.example/queue/special/status', 'GET'],
      ['https://queue.example/queue/special/result', 'GET'],
    ])
  })

  it('rejects untrusted endpoints and never retries an ambiguous submission', async () => {
    const fetch = vi.fn<typeof globalThis.fetch>()
      .mockResolvedValueOnce(new Response(null, { status: 503 }))
      .mockResolvedValueOnce(Response.json({ request_id: 'id', status_url: 'https://other.example/queue/status' }))
    const queue = createImageQueueClient({ baseUrl: 'https://queue.example/queue', fetch })
    await expect(queue.submit('org/model', {})).rejects.toThrow('503')
    expect(fetch).toHaveBeenCalledTimes(1)
    await expect(queue.submit('org/model', {})).rejects.toThrow('unexpected endpoint')
    await expect(queue.downloadImage('http://127.0.0.1/file.png')).rejects.toThrow('unexpected media origin')
    expect(fetch).toHaveBeenCalledTimes(2)
  })

  it('does not fetch the result of a failed job', async () => {
    const fetch = vi.fn<typeof globalThis.fetch>().mockResolvedValueOnce(Response.json({ status: 'FAILED' }))
    const queue = createImageQueueClient({ baseUrl: 'https://queue.example/queue', fetch })
    await expect(queue.result({
      requestId: 'id',
      statusUrl: 'https://queue.example/queue/status',
      resultUrl: 'https://queue.example/queue/result',
    })).rejects.toThrow('task failed')
    expect(fetch).toHaveBeenCalledTimes(1)
  })
})
