import type { ImageModel } from '@earendil-works/pi-ai'
import data from './data/qiniu.json' with { type: 'json' }

const models = data as {
  'qiniu-image-queue': Record<string, ImageModel<'qiniu-image-queue'>>
  'image-volcengine': Record<string, ImageModel<'image-volcengine'>>
}

export const QINIU_QUEUE_IMAGE_MODELS = Object.values(models['qiniu-image-queue'])

export const MODELINK_VOLCENGINE_IMAGE_MODELS = Object.values(models['image-volcengine'])
