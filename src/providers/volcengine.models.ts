import type { ImageModel } from '@earendil-works/pi-ai'
import data from './data/volcengine.json' with { type: 'json' }

export const VOLCENGINE_IMAGE_MODELS = Object.values(data['image-volcengine']) as ImageModel<'image-volcengine'>[]

export const VOLCENGINE_VIDEO_MODELS: Readonly<Record<string, string>> = Object.freeze(data['video-volcengine'])
