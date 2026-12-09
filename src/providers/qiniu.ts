import type { ImageModel, ImagesOptions, Provider } from '@earendil-works/pi-ai'
import type { ImageQueueWaitOptions } from '../api/image-queue.js'
import type { QueueImageInput } from '../api/queued-images.js'
import type { VideoQueueClient } from '../api/video-queue.js'
import type { FalVideoQueueTicket } from './fal.js'
import type { ImageClientCredentials, ImageGenerationClient } from './image-adapter.js'
import { envApiKeyAuth } from '@earendil-works/pi-ai'
import { createFalQueueClient, readFalVideoResult } from '../api/fal-queue.js'
import { queuedImages } from '../api/queued-images.js'
import { imageAdapter } from './image-adapter.js'

export interface QiniuImageProviderOptions extends Omit<ImageQueueWaitOptions, 'signal'> {
  id?: string
  baseUrl?: string
  mediaOrigins?: readonly string[]
}

const api = 'qiniu-image-queue'
const catalog = {
  'google/nano-banana-2.1': 'Nano Banana 2.1',
  'fal-ai/gemini-3-pro-image-preview': 'Nano Banana Pro',
}

function imagePayload({ prompt, references }: QueueImageInput, options?: ImagesOptions): Record<string, unknown> {
  const resolution = options?.size
  if (resolution !== undefined && !['1K', '2K', '4K'].includes(resolution))
    throw new Error('Qiniu image resolution must be 1K, 2K or 4K')
  return {
    prompt,
    num_images: 1,
    ...(options?.aspectRatio
      ? { aspect_ratio: options?.aspectRatio }
      : {}),
    ...(resolution
      ? { resolution }
      : {}),
    ...(references.length
      ? { image_urls: references }
      : {}),
  }
}

function queueEndpoint(baseUrl = 'https://api.qnaigc.com/queue'): URL {
  const endpoint = new URL(baseUrl)
  endpoint.pathname = endpoint.pathname.replace(/\/+$/, '').replace(/\/v1$/, '/queue')
  if (!endpoint.pathname || endpoint.pathname === '/')
    endpoint.pathname = '/queue'
  return endpoint
}

function qiniuAdapter(config: QiniuImageProviderOptions): ReturnType<typeof imageAdapter> {
  const id = config.id ?? 'qiniu-queue'
  const endpoint = queueEndpoint(config.baseUrl)
  const models: ImageModel<typeof api>[] = Object.entries(catalog).map(([model, name]) => ({
    type: 'image',
    id: model,
    name,
    api,
    provider: id,
    baseUrl: endpoint.href,
    input: ['text', 'image'],
    output: ['image'],
    cost: {
      input: 0,
      output: 0,
      cacheRead: 0,
      cacheWrite: 0,
    },
  }))

  return imageAdapter({
    id,
    name: 'Qiniu Image Queue',
    baseUrl: endpoint.href,
    auth: {
      apiKey: envApiKeyAuth('Qiniu API key', ['QINIU_API_KEY']),
    },
    models,
  }, api, queuedImages({
    ...config,
    authorization: 'Bearer',
    mediaOrigins: config.mediaOrigins ?? [
      endpoint.origin,
      'https://aitoken-image.qnaigc.com',
      'https://aitoken-video.qnaigc.com',
    ],
    payload: imagePayload,
  }))
}

export function createQiniuImageProvider(config: QiniuImageProviderOptions = {}): Provider {
  return qiniuAdapter(config).provider()
}

export function createQiniuImageClient(config: QiniuImageProviderOptions & ImageClientCredentials): ImageGenerationClient {
  return qiniuAdapter(config).client(config)
}

export type QiniuKlingVideoInput = {
  prompt: string
  negativePrompt?: string
  duration?: 5 | 10
  cfgScale?: number
} & ({
  type: 'text'
  aspectRatio?: '16:9' | '9:16' | '1:1'
} | {
  type: 'image'
  mode?: 'standard' | 'pro'
  imageUrl: string
  tailImageUrl?: string
})

export interface QiniuVideoClientOptions extends ImageClientCredentials {
  baseUrl?: string
}

export function createQiniuVideoClient(config: QiniuVideoClientOptions): VideoQueueClient<QiniuKlingVideoInput, FalVideoQueueTicket> {
  const apiKey = config.apiKey.trim()
  if (!apiKey)
    throw new Error('Modelink API key is required')
  const queue = createFalQueueClient({
    baseUrl: queueEndpoint(config.baseUrl).href,
    fetch: config.fetch,
    headers: { authorization: `Key ${apiKey}` },
  }, 'Video')
  const requestRoute = 'fal-ai/kling-video'
  return {
    async submit(input, options) {
      const payload = {
        prompt: input.prompt,
        negative_prompt: input.negativePrompt,
        duration: input.duration?.toString(),
        cfg_scale: input.cfgScale,
      }
      const submitOptions = { ...options, requestRoute }
      if (input.type === 'text') {
        return queue.submit(`${requestRoute}/v2.5-turbo/pro/text-to-video`, {
          ...payload,
          aspect_ratio: input.aspectRatio,
        }, submitOptions)
      }
      return queue.submit(`${requestRoute}/v2.5-turbo/${input.mode ?? 'pro'}/image-to-video`, {
        ...payload,
        image_url: input.imageUrl,
        tail_image_url: input.tailImageUrl,
      }, submitOptions)
    },
    getStatus: queue.getStatus,
    getResult: async (ticket, signal) => readFalVideoResult(await queue.getResult(ticket, signal), 'Modelink'),
    waitForResult: async (ticket, options) => readFalVideoResult(await queue.waitForResult(ticket, options), 'Modelink'),
  }
}
