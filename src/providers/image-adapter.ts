import type { CreateProviderOptions, ImageApi, ImageModel, ImagesOptions, Provider } from '@earendil-works/pi-ai'
import type { ImageGenerationRequest } from '../api/image-input.js'
import type { ImageGenerationResult } from '../api/image-usage.js'
import { createProvider } from '@earendil-works/pi-ai'
import { fromPiImagesContext } from '../api/image-input.js'

export interface GenerateImagesRequest extends ImageGenerationRequest {
  model?: string
  size?: string
  aspectRatio?: string
}

export interface ImageGenerationClient {
  generateImages: (request: GenerateImagesRequest, options?: ImagesOptions) => Promise<ImageGenerationResult>
}

export interface ImageClientCredentials {
  apiKey: string
  fetch?: typeof globalThis.fetch
}

type Generate = (
  model: ImageModel<ImageApi>,
  input: ImageGenerationRequest,
  options?: ImagesOptions,
) => Promise<ImageGenerationResult>

interface ImageAdapter {
  provider: () => Provider
  client: (credentials: ImageClientCredentials) => ImageGenerationClient
}

export function imageAdapter(
  config: Pick<CreateProviderOptions, 'id' | 'name' | 'baseUrl' | 'auth'> & { models: readonly ImageModel<ImageApi>[] },
  api: ImageApi,
  generate: Generate,
): ImageAdapter {
  return {
    provider: () => createProvider({
      ...config,
      images: {
        [api]: {
          generateImages: (model, context, options) => generate(model, fromPiImagesContext(context), options),
        },
      },
    }),
    client: ({ apiKey, fetch }) => ({
      async generateImages({ model, size, aspectRatio, ...input }, options) {
        const selected = model === undefined
          ? config.models[0]
          : config.models.find(item => item.id === model)
        if (!selected)
          throw new Error(`Unknown image model: ${model ?? 'default'}`)
        return generate(selected, input, {
          ...options,
          apiKey: options?.apiKey ?? apiKey,
          fetch: options?.fetch ?? fetch,
          size: options?.size ?? size,
          aspectRatio: options?.aspectRatio ?? aspectRatio,
        })
      },
    }),
  }
}
