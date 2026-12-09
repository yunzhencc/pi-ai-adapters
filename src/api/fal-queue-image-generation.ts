import type { AssistantImages, ImageApi, ImageModel, ImagesOptions } from '@earendil-works/pi-ai'
import type { ImageQueueOptions, ImageQueueWaitOptions } from './fal-queue-images.js'
import type { ImageGenerationRequest } from './image-input.js'
import { createImageQueueClient } from './fal-queue-images.js'
import { imageReferences } from './image-input.js'

export interface QueueImageInput {
  prompt: string
  references: string[]
}

function imageUrls(value: unknown): string[] {
  if (!value || typeof value !== 'object' || !('images' in value) || !Array.isArray(value.images) || !value.images.length)
    throw new Error('Image queue did not return images')
  return value.images.map((image: unknown) => {
    if (!image || typeof image !== 'object' || !('url' in image) || typeof image.url !== 'string')
      throw new Error('Image queue returned an invalid image URL')
    return image.url
  })
}

type QueueImagesConfig = Omit<ImageQueueWaitOptions, 'signal'> & Pick<ImageQueueOptions, 'mediaOrigins' | 'allowMediaUrl'> & {
  authorization: 'Bearer' | 'Key'
  payload: (input: QueueImageInput, options: ImagesOptions | undefined, model: ImageModel<ImageApi>) => Record<string, unknown>
  routes?: (modelId: string, edit: boolean) => { route: string, requestRoute: string } | undefined
}

export function queuedImages(config: QueueImagesConfig): (
  model: ImageModel<ImageApi>,
  input: ImageGenerationRequest,
  options?: ImagesOptions,
) => Promise<AssistantImages> {
  return async (model, request, options) => {
    const result: AssistantImages = {
      api: model.api,
      provider: model.provider,
      model: model.id,
      output: [],
      stopReason: 'stop',
      timestamp: Date.now(),
    }
    try {
      const input = {
        prompt: request.prompt,
        references: imageReferences(request),
      }
      const payload = config.payload(input, options, model)
      if (!options?.apiKey?.trim())
        throw new Error('Image queue API key is required')
      const headers = new Headers()
      for (const [name, value] of Object.entries(options.headers ?? {})) {
        if (value !== null)
          headers.set(name, value)
      }
      headers.set('authorization', `${config.authorization} ${options.apiKey.trim()}`)
      const onResponse = options.onResponse
      const queue = createImageQueueClient({
        baseUrl: model.baseUrl,
        fetch: options.fetch,
        headers,
        mediaOrigins: config.mediaOrigins,
        allowMediaUrl: config.allowMediaUrl,
        onResponse: onResponse
          ? response => onResponse({
            status: response.status,
            headers: Object.fromEntries(response.headers),
          }, model)
          : undefined,
      })
      const edit = input.references.length > 0
      const { route, requestRoute } = config.routes?.(model.id, edit) ?? {
        route: edit
          ? `${model.id}/edit`
          : model.id,
        requestRoute: model.id,
      }
      const ticket = await queue.submit(route, await options.onPayload?.(payload, model) ?? payload, {
        requestRoute,
        signal: options.signal,
      })
      result.responseId = ticket.requestId
      const response = await queue.result(ticket, { ...config, signal: options.signal })
      for (const url of imageUrls(response))
        result.output.push(await queue.downloadImage(url, options.signal))
    }
    catch (error) {
      result.output = []
      result.stopReason = options?.signal?.aborted ? 'aborted' : 'error'
      result.errorMessage = error instanceof Error
        ? error.message
        : 'Image queue generation failed'
    }
    return result
  }
}
