import type { ImageModel, ImagesOptions, Provider } from '@earendil-works/pi-ai'
import type { ImageQueueWaitOptions } from '../api/image-queue.js'
import type { QueueImageInput } from '../api/queued-images.js'
import type { VideoQueueClient, VideoQueueTicket } from '../api/video-queue.js'
import type { ImageClientCredentials, ImageGenerationClient } from './image-adapter.js'
import { envApiKeyAuth } from '@earendil-works/pi-ai'
import { createFalQueueClient, readFalVideoResult } from '../api/fal-queue.js'
import { queuedImages } from '../api/queued-images.js'
import { imageAdapter } from './image-adapter.js'

export interface FalImageProviderOptions extends Omit<ImageQueueWaitOptions, 'signal'> {
  id?: string
  baseUrl?: string
  mediaOrigins?: readonly string[]
}

const api = 'fal-image-queue'
const fluxModel = 'fal-ai/flux-2'

function imageSize(options?: ImagesOptions): { width: number, height: number } | undefined {
  let { size, aspectRatio } = options ?? {}
  if (aspectRatio === 'auto')
    aspectRatio = undefined
  if (!size && !aspectRatio)
    return
  size ??= '1K'
  if (size !== '1K' && size !== '2K')
    throw new Error('FLUX.2 size must be 1K or 2K')
  const ratio = /^(\d{1,3}):(\d{1,3})$/.exec(aspectRatio ?? '1:1')
  if (!ratio || Number(ratio[1]) === 0 || Number(ratio[2]) === 0)
    throw new Error('FLUX.2 aspect ratio must be a positive width:height ratio')
  const width = Number(ratio[1])
  const height = Number(ratio[2])
  const pixels = size === '1K'
    ? 1024
    : 2048
  const scale = pixels / Math.max(width, height)
  const dimensions = {
    width: Math.round(width * scale),
    height: Math.round(height * scale),
  }
  if (Math.min(dimensions.width, dimensions.height) < 512)
    throw new Error('FLUX.2 image dimensions must be between 512 and 2048 pixels')
  return dimensions
}

function falPayload({ prompt, references }: QueueImageInput, options?: ImagesOptions): Record<string, unknown> {
  const size = imageSize(options)
  return {
    prompt,
    num_images: 1,
    ...(size
      ? { image_size: size }
      : {}),
    ...(references.length
      ? { image_urls: references }
      : {}),
  }
}

function falMediaUrl(url: URL): boolean {
  return url.protocol === 'https:' && !url.port
    && (url.hostname === 'fal.media' || url.hostname.endsWith('.fal.media'))
}

function falAdapter(config: FalImageProviderOptions): ReturnType<typeof imageAdapter> {
  const id = config.id ?? 'fal-queue'
  const baseUrl = config.baseUrl ?? 'https://queue.fal.run'
  const model: ImageModel<typeof api> = {
    type: 'image',
    id: fluxModel,
    name: 'FLUX.2',
    api,
    provider: id,
    baseUrl,
    input: ['text', 'image'],
    output: ['image'],
    cost: {
      input: 0,
      output: 0,
      cacheRead: 0,
      cacheWrite: 0,
    },
  }
  return imageAdapter({
    id,
    name: 'fal.ai Image Queue',
    baseUrl,
    auth: {
      apiKey: envApiKeyAuth('fal.ai API key', ['FAL_KEY']),
    },
    models: [model],
  }, api, queuedImages({
    ...config,
    authorization: 'Key',
    allowMediaUrl: config.mediaOrigins === undefined
      ? falMediaUrl
      : undefined,
    payload: falPayload,
  }))
}

export function createFalImageProvider(config: FalImageProviderOptions = {}): Provider {
  return falAdapter(config).provider()
}

export function createFalImageClient(config: FalImageProviderOptions & ImageClientCredentials): ImageGenerationClient {
  return falAdapter(config).client(config)
}

export interface FalWanTextToVideoInput {
  prompt: string
  resolution?: '480p' | '580p' | '720p'
  aspectRatio?: '16:9' | '9:16'
}

export interface FalVideoQueueTicket extends VideoQueueTicket {
  statusUrl: string
  resultUrl: string
}

export interface FalVideoClientOptions {
  apiKey: string
  fetch?: typeof globalThis.fetch
  baseUrl?: string
}

export function createFalVideoClient(config: FalVideoClientOptions): VideoQueueClient<FalWanTextToVideoInput, FalVideoQueueTicket> {
  const apiKey = config.apiKey.trim()
  if (!apiKey)
    throw new Error('fal.ai API key is required')
  const queue = createFalQueueClient({
    baseUrl: config.baseUrl ?? 'https://queue.fal.run',
    fetch: config.fetch,
    headers: { authorization: `Key ${apiKey}` },
  }, 'Video')
  return {
    submit: ({ prompt, resolution, aspectRatio }, options) => queue.submit('fal-ai/wan-t2v', {
      prompt,
      resolution,
      aspect_ratio: aspectRatio,
    }, options),
    getStatus: queue.getStatus,
    getResult: async (ticket, signal) => readFalVideoResult(await queue.getResult(ticket, signal), 'fal.ai'),
    waitForResult: async (ticket, options) => readFalVideoResult(await queue.waitForResult(ticket, options), 'fal.ai'),
  }
}
