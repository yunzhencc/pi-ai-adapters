import type { ImageModel } from '@earendil-works/pi-ai'
import data from './data/qiniu.json' with { type: 'json' }

export const QINIU_QUEUE_IMAGE_MODELS = Object.values(data['qiniu-image-queue']) as ImageModel<'qiniu-image-queue'>[]

export const MODELINK_VOLCENGINE_IMAGE_MODELS = Object.values(data['image-volcengine']) as ImageModel<'image-volcengine'>[]
