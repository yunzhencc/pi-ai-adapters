import type { qiniuSeedance25FlashModel, QiniuWanVideoInput, QiniuWanVideoModel } from 'pi-ai-adapters/qiniu'

const seedance25FlashModel: typeof qiniuSeedance25FlashModel = 'bytedance/doubao-seedance-2-5-flash-261115'

export type VideoModelId = typeof qiniuSeedance25FlashModel | QiniuWanVideoModel | 'kling-video-o1' | 'kling-v2-6' | 'kling-v2-5-turbo'
export const videoModeLabels = {
  'text': '文生视频',
  'reference': '全能参考',
  'image': '图生视频',
  'start-end': '首尾帧',
  'image-reference': '图片参考',
  'edit': '视频编辑',
  'extend': '视频续写',
} as const

export type VideoMode = keyof typeof videoModeLabels

export function videoModeOptions(model: VideoModelId, images: number, videoCount: number): { mode: VideoMode, reason?: string }[] {
  const { modes, maxVideoReferences } = videoCapabilities(model)
  const hasVideo = videoCount > 0
  const supportsVideoReference = maxVideoReferences > 0
  const reasons: Partial<Record<VideoMode, string>> = {
    ...(images || hasVideo
      ? { text: '请先移除已连接的素材' }
      : {}),
    ...(!(images || (hasVideo && supportsVideoReference)) || (hasVideo && !supportsVideoReference)
      ? {
          reference: supportsVideoReference ? '需要至少一张参考图或一段参考视频' : '需要至少一张图片，且不能有源视频',
        }
      : {}),
    ...(images !== 1 || hasVideo
      ? { image: '需要一张首帧图片，且不能有源视频' }
      : {}),
    ...(images < 1 || images > 2 || hasVideo
      ? { 'start-end': '需要一张首帧图，可附加一张尾帧图，且不能有源视频' }
      : {}),
    ...(!images || hasVideo
      ? { 'image-reference': '需要至少一张参考图，且不能有视频' }
      : {}),
    ...(videoCount !== 1
      ? { edit: '需要且仅接受一段源视频，可附加参考图' }
      : {}),
    ...(!hasVideo || videoCount > maxVideoReferences
      ? { extend: `需要 1–${maxVideoReferences} 段参考视频` }
      : {}),
  }
  return modes.map(mode => ({
    mode,
    reason: mode === 'reference' && maxVideoReferences > 0 && videoCount > maxVideoReferences
      ? `最多添加 ${maxVideoReferences} 段视频。`
      : reasons[mode],
  }))
}

export function selectVideoMode(model: VideoModelId, images: number, videoCount: number, preferred?: VideoMode): VideoMode | undefined {
  const options = videoModeOptions(model, images, videoCount)
  return options.find(option => option.mode === preferred && !option.reason)?.mode
    ?? options.find(option => !option.reason)?.mode
}

type VideoRatio = NonNullable<QiniuWanVideoInput['aspectRatio']>
type VideoResolution = NonNullable<QiniuWanVideoInput['resolution']>

export interface VideoSettings {
  aspectRatio: VideoRatio
  resolution?: VideoResolution
  duration: number
  audio?: boolean
  count: number
}

const wanRatios = [
  'adaptive',
  '21:9',
  '16:9',
  '9:16',
  '4:3',
  '1:1',
  '3:4',
] as const
const klingRatios = ['16:9', '9:16', '1:1'] as const
const resolutions = ['480P', '720P', '1080P'] as const
const counts = [1, 2, 4] as const

export function isWanModel(model: VideoModelId): model is QiniuWanVideoModel {
  return model === 'alibaba/wan-3.0-prime' || model === 'alibaba/wan-3.0'
}

interface VideoCapabilities {
  ratios: readonly VideoRatio[]
  resolutions: readonly VideoResolution[]
  durations: readonly number[]
  audio: boolean
  modes: readonly VideoMode[]
  counts: readonly number[]
  maxVideoReferences: number
}

export function videoCapabilities(model: VideoModelId): VideoCapabilities {
  const wan = isWanModel(model)
  if (model === seedance25FlashModel) {
    return {
      ratios: wanRatios,
      resolutions: ['480P', '720P'],
      durations: Array.from({ length: 27 }, (_, index) => index + 4),
      audio: true,
      modes: [
        'text',
        'reference',
        'image',
        'start-end',
        'image-reference',
        'edit',
        'extend',
      ],
      maxVideoReferences: 5,
      counts,
    }
  }
  return {
    ratios: wan ? wanRatios : klingRatios,
    resolutions: wan
      ? resolutions
      : [],
    durations: wan
      ? Array.from({ length: 29 }, (_, index) => index + 2)
      : [5, 10],
    audio: wan || model === 'kling-v2-6',
    modes: model === 'kling-video-o1'
      ? [
          'text',
          'reference',
          'image',
          'start-end',
          'edit',
        ]
      : wan
        ? ['text', 'reference']
        : ['text'],
    maxVideoReferences: model === 'kling-video-o1'
      ? 1
      : 0,
    counts,
  }
}

function allowed<Value>(values: readonly Value[], value: unknown, fallback: Value): Value {
  return values.find(candidate => candidate === value) ?? fallback
}

export function normalizeVideoSettings(model: VideoModelId, input: Partial<Record<keyof VideoSettings, unknown>> = {}): VideoSettings {
  const options = videoCapabilities(model)
  return {
    aspectRatio: allowed<VideoRatio>(options.ratios, input.aspectRatio, model === seedance25FlashModel
      ? 'adaptive'
      : '16:9'),
    ...(options.resolutions.length && {
      resolution: allowed<VideoResolution>(options.resolutions, input.resolution, '720P'),
    }),
    duration: allowed(options.durations, input.duration, 5),
    ...(options.audio && {
      audio: typeof input.audio === 'boolean'
        ? input.audio
        : true,
    }),
    count: allowed<number>(options.counts, input.count, 1),
  }
}
