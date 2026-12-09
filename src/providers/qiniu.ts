import type { ImagesOptions, Provider } from '@earendil-works/pi-ai'
import type { QueueImageInput } from '../api/fal-queue-image-generation.js'
import type { ImageQueueWaitOptions } from '../api/fal-queue-images.js'
import type { VideoQueueClient, VideoQueueResult } from '../api/video-queue.js'
import type { FalVideoQueueTicket } from './fal.js'
import type { ImageClientCredentials, ImageGenerationClient } from './image-adapter.js'
import { envApiKeyAuth } from '@earendil-works/pi-ai'
import { queuedImages } from '../api/fal-queue-image-generation.js'
import { createFalQueueClient, readFalVideoResult } from '../api/fal-queue.js'
import { QINIU_QUEUE_IMAGE_MODELS } from '../models.generated.js'
import { imageAdapter } from './image-adapter.js'

export interface QiniuImageProviderOptions extends Omit<ImageQueueWaitOptions, 'signal'> {
  id?: string
  baseUrl?: string
  mediaOrigins?: readonly string[]
}

const api = 'qiniu-image-queue'

function gptImageSize(options?: ImagesOptions): { width: number, height: number } | undefined {
  const { size, aspectRatio } = options ?? {}
  if (!size && (!aspectRatio || aspectRatio === 'auto'))
    return
  const longEdge = { '1K': 1024, '2K': 2048, '4K': 3840 }[size ?? '1K']
  if (!longEdge)
    throw new Error('Qiniu image resolution must be 1K, 2K or 4K')
  const ratio = /^(\d{1,3}):(\d{1,3})$/.exec(aspectRatio && aspectRatio !== 'auto'
    ? aspectRatio
    : '1:1')
  const width = Number(ratio?.[1])
  const height = Number(ratio?.[2])
  const longest = Math.max(width, height)
  if (!ratio || Math.min(width, height) <= 0 || longest > 3 * Math.min(width, height))
    throw new Error('Qiniu GPT Image aspect ratio must be between 1:3 and 3:1')
  const scale = Math.min(longEdge / longest, Math.sqrt(8_294_400 / (width * height)))
  const dimensions = { width: Math.floor(width * scale / 16) * 16, height: Math.floor(height * scale / 16) * 16 }
  if (dimensions.width * dimensions.height < 655_360) {
    const minimumScale = Math.sqrt(655_360 / (width * height))
    dimensions.width = Math.ceil(width * minimumScale / 16) * 16
    dimensions.height = Math.ceil(height * minimumScale / 16) * 16
  }
  return {
    width: Math.max(dimensions.width, Math.ceil(dimensions.height / 48) * 16),
    height: Math.max(dimensions.height, Math.ceil(dimensions.width / 48) * 16),
  }
}

function gptImageRoutes(modelId: string, edit: boolean): { route: string, requestRoute: string } | undefined {
  const variant = /^(openai\/gpt-image-2\.[56])-(flare|sunburst)$/.exec(modelId)
  if (variant)
    return { route: `${variant[1]}/${variant[2]}/${edit ? 'edit' : 'text-to-image'}`, requestRoute: variant[1] }
}

function imagePayload({ prompt, references }: QueueImageInput, options: ImagesOptions | undefined, fixedResolution: boolean): Record<string, unknown> {
  const resolution = options?.size
  if (fixedResolution && resolution !== undefined && resolution !== '1K')
    throw new Error('Qiniu Gemini 3.1 Flash Lite only supports 1K')
  if (resolution !== undefined && !['1K', '2K', '4K'].includes(resolution))
    throw new Error('Qiniu image resolution must be 1K, 2K or 4K')
  return {
    prompt,
    num_images: 1,
    ...(options?.aspectRatio
      ? { aspect_ratio: options?.aspectRatio }
      : {}),
    ...(resolution && !fixedResolution
      ? { resolution }
      : {}),
    ...(references.length
      ? { image_urls: references }
      : {}),
  }
}

function queueEndpoint(baseUrl = QINIU_QUEUE_IMAGE_MODELS[0].baseUrl): URL {
  const endpoint = new URL(baseUrl)
  endpoint.pathname = endpoint.pathname.replace(/\/+$/, '').replace(/\/v1$/, '/queue')
  if (!endpoint.pathname || endpoint.pathname === '/')
    endpoint.pathname = '/queue'
  return endpoint
}

function qiniuAdapter(config: QiniuImageProviderOptions): ReturnType<typeof imageAdapter> {
  const id = config.id ?? QINIU_QUEUE_IMAGE_MODELS[0].provider
  const endpoint = queueEndpoint(config.baseUrl)
  const models = QINIU_QUEUE_IMAGE_MODELS.map(model => ({
    ...model,
    provider: id,
    baseUrl: endpoint.href,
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
    routes: gptImageRoutes,
    payload: (input, options, model) => {
      if (!model.id.startsWith('openai/gpt-image-'))
        return imagePayload(input, options, model.id === 'google/nano-banana-2-lite')
      const size = gptImageSize(options)
      return {
        prompt: input.prompt,
        num_images: 1,
        ...(size
          ? { image_size: size }
          : {}),
        ...(input.references.length
          ? { image_urls: input.references }
          : {}),
      }
    },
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

export type QiniuKling26VideoInput = ({
  prompt: string
  negativePrompt?: string
  duration?: 5 | 10
  generateAudio?: boolean
} & ({
  type: 'text'
  aspectRatio?: '16:9' | '9:16' | '1:1'
  cfgScale?: number
} | {
  type: 'image'
  imageUrl: string
  tailImageUrl?: string
})) | {
  type: 'motion-control'
  mode?: 'standard' | 'pro'
  prompt?: string
  imageUrl: string
  videoUrl: string
  characterOrientation: 'image' | 'video'
  keepOriginalSound?: boolean
}

export type QiniuWanVideoModel = 'alibaba/wan-3.0' | 'alibaba/wan-3.0-prime'

export interface QiniuWanVideoReference {
  type: 'reference_image' | 'reference_video' | 'reference_audio' | 'file' | 'link'
  url: string
}

export type QiniuWanVideoInput = {
  duration?: number
  resolution?: '480P' | '720P' | '1080P'
  aspectRatio?: 'adaptive' | '21:9' | '16:9' | '4:3' | '1:1' | '3:4' | '9:16'
  audio?: boolean
  promptExtend?: boolean
  watermark?: boolean
} & ({
  type: 'text'
  prompt: string
} | {
  type: 'image'
  prompt?: string
  imageUrl: string
} | {
  type: 'start-end'
  prompt?: string
  imageUrl: string
  tailImageUrl: string
} | {
  type: 'reference'
  prompt?: string
  media: readonly QiniuWanVideoReference[]
})

function wanVideoRequest(input: QiniuWanVideoInput): Record<string, unknown> {
  let media: readonly { type: string, url: string }[] | undefined
  if (input.type === 'text' && !input.prompt.trim())
    throw new Error('Wan text-to-video requires a prompt')
  if (input.type === 'image' || input.type === 'start-end') {
    media = [
      { type: 'first_frame', url: input.imageUrl },
    ]
    if (input.type === 'start-end') {
      media = [
        ...media,
        { type: 'last_frame', url: input.tailImageUrl },
      ]
    }
  }
  if (input.type === 'reference') {
    if (!input.media.length)
      throw new Error('Wan reference-to-video requires at least one reference')
    media = input.media
  }
  if (media?.some(item => !item.url.trim()))
    throw new Error('Wan video requires a URL for each media item')
  if (input.duration !== undefined && (!Number.isInteger(input.duration) || (input.duration !== -1 && (input.duration < 2 || input.duration > 30))))
    throw new Error('Wan video duration must be -1 (automatic) or an integer from 2 to 30 seconds')
  return {
    prompt: input.prompt,
    media,
    duration: input.duration,
    resolution: input.resolution,
    ratio: input.aspectRatio,
    audio: input.audio,
    prompt_extend: input.promptExtend,
    watermark: input.watermark,
  }
}

export function createQiniuVideoClient(config: QiniuVideoClientOptions & { model: QiniuWanVideoModel }): VideoQueueClient<QiniuWanVideoInput, FalVideoQueueTicket>
export function createQiniuVideoClient(config: QiniuVideoClientOptions & { model: 'kling-v2-6' }): VideoQueueClient<QiniuKling26VideoInput, FalVideoQueueTicket>
export function createQiniuVideoClient(config: QiniuVideoClientOptions & { model?: undefined }): VideoQueueClient<QiniuKlingVideoInput, FalVideoQueueTicket>
export function createQiniuVideoClient(config: QiniuVideoClientOptions & { model?: QiniuWanVideoModel | 'kling-v2-6' }): VideoQueueClient<QiniuKlingVideoInput, FalVideoQueueTicket> | VideoQueueClient<QiniuKling26VideoInput, FalVideoQueueTicket> | VideoQueueClient<QiniuWanVideoInput, FalVideoQueueTicket> {
  if (config.model === 'kling-v2-6')
    return createKling26VideoClient(config)
  return config.model === undefined
    ? createKlingVideoClient(config)
    : createWanVideoClient(config, config.model)
}

function qiniuVideoQueue(config: QiniuVideoClientOptions, authorization: 'Key' | 'Bearer'): ReturnType<typeof createFalQueueClient> {
  const apiKey = config.apiKey.trim()
  if (!apiKey)
    throw new Error('Modelink API key is required')
  return createFalQueueClient({
    baseUrl: queueEndpoint(config.baseUrl).href,
    fetch: config.fetch,
    headers: { authorization: `${authorization} ${apiKey}` },
  }, 'Video')
}

function qiniuVideoResults(queue: ReturnType<typeof qiniuVideoQueue>): Omit<VideoQueueClient<never, FalVideoQueueTicket>, 'submit'> {
  function readResult(response: unknown): VideoQueueResult {
    return readFalVideoResult(response && typeof response === 'object' && !('video' in response) && 'result' in response
      ? response.result
      : response, 'Modelink')
  }
  return {
    getStatus: queue.getStatus,
    getResult: async (ticket, signal) => readResult(await queue.getResult(ticket, signal)),
    waitForResult: async (ticket, options) => readResult(await queue.waitForResult(ticket, options)),
  }
}

function createWanVideoClient(config: QiniuVideoClientOptions, model: QiniuWanVideoModel): VideoQueueClient<QiniuWanVideoInput, FalVideoQueueTicket> {
  if (model !== 'alibaba/wan-3.0' && model !== 'alibaba/wan-3.0-prime')
    throw new Error('Unknown Modelink Wan video model')
  const queue = qiniuVideoQueue(config, 'Bearer')
  return {
    async submit(input, options) {
      return queue.submit(`${model}/${input.type}-to-video`, wanVideoRequest(input), { ...options, requestRoute: model })
    },
    ...qiniuVideoResults(queue),
  }
}

const klingVideoRoute = 'fal-ai/kling-video'

function createKling26VideoClient(config: QiniuVideoClientOptions): VideoQueueClient<QiniuKling26VideoInput, FalVideoQueueTicket> {
  const queue = qiniuVideoQueue(config, 'Key')
  const route = `${klingVideoRoute}/v2.6`
  return {
    async submit(input, options) {
      const submitOptions = { ...options, requestRoute: klingVideoRoute }
      if (input.type === 'motion-control') {
        if (!input.imageUrl.trim() || !input.videoUrl.trim() || !['image', 'video'].includes(input.characterOrientation))
          throw new Error('Kling 2.6 motion control requires an image, video and character orientation')
        return queue.submit(`${route}/${input.mode ?? 'pro'}/motion-control`, {
          prompt: input.prompt,
          image_url: input.imageUrl,
          video_url: input.videoUrl,
          character_orientation: input.characterOrientation,
          keep_original_sound: input.keepOriginalSound,
        }, submitOptions)
      }
      if (!input.prompt.trim())
        throw new Error('Kling 2.6 video generation requires a prompt')
      const payload = {
        prompt: input.prompt,
        negative_prompt: input.negativePrompt,
        duration: input.duration?.toString(),
        generate_audio: input.generateAudio,
      }
      if (input.type === 'text') {
        return queue.submit(`${route}/pro/text-to-video`, {
          ...payload,
          aspect_ratio: input.aspectRatio,
          cfg_scale: input.cfgScale,
        }, submitOptions)
      }
      if (!input.imageUrl.trim())
        throw new Error('Kling 2.6 image-to-video requires a start image')
      return queue.submit(`${route}/pro/image-to-video`, {
        ...payload,
        start_image_url: input.imageUrl,
        end_image_url: input.tailImageUrl,
      }, submitOptions)
    },
    ...qiniuVideoResults(queue),
  }
}

function createKlingVideoClient(config: QiniuVideoClientOptions): VideoQueueClient<QiniuKlingVideoInput, FalVideoQueueTicket> {
  const queue = qiniuVideoQueue(config, 'Key')
  const requestRoute = klingVideoRoute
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
    ...qiniuVideoResults(queue),
  }
}
