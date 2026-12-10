import type { ImagesOptions, Provider } from '@earendil-works/pi-ai'
import type { QueueImageInput } from '../api/fal-queue-image-generation.js'
import type { ImageQueueWaitOptions } from '../api/fal-queue-images.js'
import type { ImageClientCredentials, ImageGenerationClient } from './image-adapter.js'
import { envApiKeyAuth } from '@earendil-works/pi-ai'
import { queuedImages } from '../api/fal-queue-image-generation.js'
import { qiniuImageUsage } from '../api/qiniu-image-usage.js'
import { queueEndpoint } from '../api/qiniu-queue.js'
import { imageAdapter } from './image-adapter.js'
import { QINIU_QUEUE_IMAGE_MODELS } from './qiniu.models.js'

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
    usage: (response, model) => qiniuImageUsage(response, model.id, model.baseUrl),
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

export type { QiniuKling26VideoInput, QiniuKlingVideoInput, QiniuVideoClientOptions, QiniuWanVideoInput, QiniuWanVideoModel, QiniuWanVideoReference } from '../api/qiniu-video.js'
export { createQiniuVideoClient } from '../api/qiniu-video.js'

export { QINIU_CHAT_MODELS } from './qiniu.models.js'
