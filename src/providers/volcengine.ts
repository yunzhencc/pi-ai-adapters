import type { AssistantImages, Provider } from '@earendil-works/pi-ai'
import type {
  VolcengineImage,
  VolcengineImageResponse,
  VolcengineImagesClientOptions,
} from '../api/volcengine-images.js'
import type { ImageClientCredentials, ImageGenerationClient } from './image-adapter.js'
import { envApiKeyAuth } from '@earendil-works/pi-ai'
import { imageReferences } from '../api/image-input.js'
import { createVolcengineImagesClient } from '../api/volcengine-images.js'
import { MODELINK_VOLCENGINE_IMAGE_MODELS, VOLCENGINE_IMAGE_MODELS } from '../models.generated.js'
import { imageAdapter } from './image-adapter.js'

export { createVolcengineVideoClient } from './volcengine-video.js'
export type { VolcengineVideoClientOptions, VolcengineVideoInput, VolcengineVideoReference } from './volcengine-video.js'
export { VOLCENGINE_VIDEO_MODELS } from './volcengine.models.js'

const api = 'image-volcengine'
const targets = {
  ark: {
    name: 'Volcengine Ark',
    models: VOLCENGINE_IMAGE_MODELS,
    env: ['ARK_API_KEY', 'VOLCENGINE_API_KEY'],
  },
  modelink: {
    name: 'Qiniu Modelink',
    models: MODELINK_VOLCENGINE_IMAGE_MODELS,
    env: ['MODELINK_API_KEY', 'QINIU_API_KEY'],
  },
}

export interface VolcengineProviderOptions {
  target?: keyof typeof targets
  endpoint?: string
  model?: string
  timeoutMs?: number
}

export interface VolcengineLayerClientOptions extends VolcengineProviderOptions, Omit<VolcengineImagesClientOptions, 'endpoint' | 'timeoutMs'> {}

export interface VolcengineLayerRequest {
  image: string
  prompt?: string
  size?: 'auto' | '1K' | '1.5K' | '2K'
  maxImages?: number
  textRecognition?: boolean
  responseFormat?: 'url' | 'b64_json'
  watermark?: boolean
}

export interface VolcengineLayer extends VolcengineImage {
  z_index: number
}

export interface VolcengineLayerResult extends Omit<VolcengineImageResponse, 'data'> {
  base: VolcengineLayer
  layers: VolcengineLayer[]
}

export interface VolcengineLayerClient {
  decomposeImage: (input: VolcengineLayerRequest, signal?: AbortSignal) => Promise<VolcengineLayerResult>
}

function validateLayerInput(image: string, maxImages?: number): void {
  if (maxImages !== undefined && (!Number.isSafeInteger(maxImages) || maxImages < 2 || maxImages > 100))
    throw new RangeError('maxImages must be an integer between 2 and 100')
  if (/^data:image\/(?:png|jpeg);base64,[\d+/=a-z]+$/i.test(image))
    return
  if (!/^https?:\/\//i.test(image))
    throw new Error('Image must be a public URL or a PNG/JPEG data URI')
  const url = new URL(image)
  if (url.username || url.password)
    throw new Error('Image URL must not contain credentials')
}

function sortedLayers(data: VolcengineImage[]): VolcengineLayer[] {
  const indexed = data.map((image) => {
    if (image.z_index === undefined)
      throw new Error('Volcengine layer is missing its stacking index')
    return { ...image, z_index: image.z_index }
  }).sort((a, b) => a.z_index - b.z_index)
  if (indexed[0]?.z_index !== 0 || new Set(indexed.map(layer => layer.z_index)).size !== indexed.length)
    throw new Error('Volcengine returned an invalid layer order')
  return indexed
}

export function createVolcengineLayerClient(config: VolcengineLayerClientOptions): VolcengineLayerClient {
  const target = targets[config.target ?? 'ark']
  const client = createVolcengineImagesClient({ ...config, endpoint: config.endpoint ?? target.models[0].baseUrl })
  return {
    async decomposeImage(input, signal) {
      validateLayerInput(input.image, input.maxImages)
      const { data, ...metadata } = await client.generate({
        model: config.model ?? target.models[0].id,
        prompt: input.prompt,
        image: input.image,
        size: input.size,
        watermark: input.watermark,
        output_format: 'png',
        response_format: input.responseFormat ?? 'url',
        layer_decomposition: true,
        layer_decomposition_options: input.maxImages === undefined && input.textRecognition === undefined
          ? undefined
          : { max_images: input.maxImages, text_recognition: input.textRecognition },
      }, signal)
      const [base, ...layers] = sortedLayers(data)
      return { ...metadata, base, layers }
    },
  }
}

function volcengineAdapter(config: VolcengineProviderOptions): ReturnType<typeof imageAdapter> {
  const target = targets[config.target ?? 'ark']
  const endpoint = config.endpoint ?? target.models[0].baseUrl
  const models = config.model === undefined
    ? target.models.map(model => ({ ...model, baseUrl: endpoint }))
    : [
        { ...target.models[0], id: config.model, baseUrl: endpoint },
      ]
  return imageAdapter({
    id: target.models[0].provider,
    name: target.name,
    baseUrl: endpoint,
    auth: {
      apiKey: envApiKeyAuth(`${target.name} API key`, target.env),
    },
    models,
  }, api, async (model, input, options): Promise<AssistantImages> => {
    const result: AssistantImages = {
      api: model.api,
      provider: model.provider,
      model: model.id,
      output: [],
      stopReason: 'stop',
      timestamp: Date.now(),
    }
    try {
      const references = imageReferences(input)
      if (options?.aspectRatio && options.aspectRatio !== 'auto')
        throw new Error('Use size in WIDTHxHEIGHT format to set an explicit aspect ratio')
      const headers = new Headers()
      for (const [name, value] of Object.entries(options?.headers ?? {})) {
        if (value !== null)
          headers.set(name, value)
      }
      const onResponse = options?.onResponse
      const client = createVolcengineImagesClient({
        endpoint,
        apiKey: options?.apiKey ?? '',
        timeoutMs: config.timeoutMs,
        fetch: options?.fetch,
        headers,
        onResponse: onResponse
          ? response => onResponse({
            status: response.status,
            headers: Object.fromEntries(response.headers),
          }, model)
          : undefined,
      })
      const seedream4 = model.id.startsWith('doubao-seedream-4-0-')
      const payload = {
        model: model.id,
        prompt: input.prompt,
        image: references.length > 1
          ? references
          : references[0],
        size: options?.size,
        output_format: seedream4 ? undefined : 'png',
        response_format: 'b64_json',
      } as const
      const replacement = await options?.onPayload?.(payload, model)
      const response = await client.generate((replacement ?? payload) as typeof payload, options?.signal)
      result.responseId = response.requestId
      result.output = response.data.map((image) => {
        if (!image.b64_json)
          throw new Error('Volcengine did not return Base64 image data')
        return {
          type: 'image',
          mimeType: image.output_format === 'jpeg' || (seedream4 && image.output_format === undefined && image.b64_json.startsWith('/9j/'))
            ? 'image/jpeg'
            : 'image/png',
          data: image.b64_json,
        }
      })
    }
    catch (error) {
      result.stopReason = options?.signal?.aborted ? 'aborted' : 'error'
      result.errorMessage = error instanceof Error
        ? error.message
        : 'Volcengine image generation failed'
    }
    return result
  })
}

export function createVolcengineImageProvider(config: VolcengineProviderOptions = {}): Provider {
  return volcengineAdapter(config).provider()
}

export function createVolcengineImageClient(config: VolcengineProviderOptions & ImageClientCredentials): ImageGenerationClient {
  return volcengineAdapter(config).client(config)
}
