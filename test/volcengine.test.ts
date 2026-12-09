import { createModels } from '@earendil-works/pi-ai'
import { describe, expect, it, vi } from 'vitest'
import { createVolcengineImageProvider, createVolcengineLayerClient } from '../src/index.js'

const base = { z_index: 0, url: 'https://media.example/base.png' }
const layer = {
  z_index: 1,
  url: 'https://media.example/text.png',
  name: '标题',
  description: '顶部白色文字',
  output_format: 'png',
  bounding_box: {
    absolute: [10, 20, 300, 90],
    normalized: [10, 20, 293, 88],
  },
  text_recognition: {
    text: '你好',
    lines: [
      {
        runs: [
          {
            text: '你好',
            style: { bold: true },
          },
        ],
      },
    ],
  },
}
const reference = 'https://media.example/input.png'

describe('volcengine layer decomposition', () => {
  it.each([
    ['ark', 'https://ark.cn-beijing.volces.com/api/v3/images/generations', 'doubao-seedream-5-5-261028'],
    ['modelink', 'https://api.qnaigc.com/volcengine/v3/images/generations', 'bytedance/doubao-seedream-5.5'],
  ] as const)('uses the same synchronous protocol with the %s endpoint', async (target, endpoint, model) => {
    const fetch = vi.fn<typeof globalThis.fetch>().mockResolvedValueOnce(Response.json({
      created: 123,
      model,
      data: [
        layer,
        { ...base, bounding_box: null },
      ],
      usage: { generated_images: 2 },
    }, {
      headers: { 'x-request-id': 'request-1' },
    }))
    const client = createVolcengineLayerClient({ target, apiKey: 'test-key', fetch })
    const result = await client.decomposeImage({
      image: reference,
      prompt: '拆出文字',
      size: '1K',
      maxImages: 4,
      textRecognition: true,
    })
    expect(result).toEqual({
      base,
      layers: [layer],
      created: 123,
      model,
      requestId: 'request-1',
      usage: { generated_images: 2 },
    })
    expect(fetch).toHaveBeenCalledTimes(1)
    const [url, options] = fetch.mock.calls[0]
    expect(String(url)).toBe(endpoint)
    expect(options).toMatchObject({ method: 'POST', redirect: 'error' })
    expect(new Headers(options?.headers).get('authorization')).toBe('Bearer test-key')
    expect(JSON.parse(options?.body as string)).toEqual({
      model,
      prompt: '拆出文字',
      image: reference,
      size: '1K',
      output_format: 'png',
      response_format: 'url',
      layer_decomposition: true,
      layer_decomposition_options: { max_images: 4, text_recognition: true },
    })
  })

  it('rejects invalid input before an outbound request', async () => {
    const fetch = vi.fn<typeof globalThis.fetch>()
    const client = createVolcengineLayerClient({ apiKey: 'test', fetch })
    await expect(client.decomposeImage({ image: reference, maxImages: 101 })).rejects.toThrow('maxImages')
    await expect(client.decomposeImage({ image: 'data:image/webp;base64,AA==' })).rejects.toThrow('PNG/JPEG')
    expect(fetch).not.toHaveBeenCalled()
  })

  it('rejects an incomplete layer result without retrying a billable request', async () => {
    const fetch = vi.fn<typeof globalThis.fetch>().mockResolvedValueOnce(Response.json({
      data: [layer],
    }))
    const client = createVolcengineLayerClient({ apiKey: 'test', fetch })
    await expect(client.decomposeImage({ image: reference })).rejects.toThrow('invalid layer order')
    expect(fetch).toHaveBeenCalledTimes(1)
  })
})

it('registers ordinary Volcengine generation through the Pi AI entry point', async () => {
  const fetch = vi.fn<typeof globalThis.fetch>().mockResolvedValueOnce(Response.json({
    data: [
      { b64_json: 'AA==', output_format: 'png' },
    ],
  }, {
    headers: { 'x-tt-logid': 'ark-123' },
  }))
  const models = createModels()
  models.setProvider(createVolcengineImageProvider())
  const model = models.getModelOfType('image', 'volcengine', 'doubao-seedream-5-5-261028')!
  const result = await models.generateImages(model, {
    input: [
      { type: 'text', text: '红色圆形' },
    ],
  }, {
    size: '1K',
    apiKey: 'test',
    fetch,
  })
  expect(result).toMatchObject({
    stopReason: 'stop',
    api: 'image-volcengine',
    responseId: 'ark-123',
    output: [
      { type: 'image', mimeType: 'image/png', data: 'AA==' },
    ],
  })
  expect(JSON.parse(fetch.mock.calls[0][1]?.body as string)).toEqual({
    model: 'doubao-seedream-5-5-261028',
    prompt: '红色圆形',
    size: '1K',
    output_format: 'png',
    response_format: 'b64_json',
  })
})
