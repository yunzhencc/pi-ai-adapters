import type { ImageModel } from '@earendil-works/pi-ai'
import data from './data/fal-ai.json' with { type: 'json' }

export const FAL_QUEUE_IMAGE_MODELS = Object.values(data['fal-image-queue']) as ImageModel<'fal-image-queue'>[]
