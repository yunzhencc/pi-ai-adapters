import type { QiniuWanVideoInput, QiniuWanVideoModel } from 'pi-ai-adapters/qiniu'

export type VideoModelId = QiniuWanVideoModel | 'kling-video-o1' | 'kling-v2-6' | 'kling-v2-5-turbo'
export const videoModeLabels = {
  'text': '文生视频',
  'reference': '全能参考',
  'image': '图生视频',
  'start-end': '首尾帧',
  'edit': '视频编辑',
} as const

export type VideoMode = keyof typeof videoModeLabels

export function videoModeOptions(model: VideoModelId, images: number, hasVideo: boolean): { mode: VideoMode, reason?: string }[] {
  const reasons: Partial<Record<VideoMode, string>> = {
    ...(images || hasVideo
      ? { text: '请先移除已连接的素材' }
      : {}),
    ...(!images || hasVideo
      ? { reference: '需要至少一张图片，且不能有源视频' }
      : {}),
    ...(images !== 1 || hasVideo
      ? { image: '需要一张首帧图片，且不能有源视频' }
      : {}),
    ...(images !== 2 || hasVideo
      ? { 'start-end': '需要两张图片，按引用顺序作为首帧和尾帧' }
      : {}),
    ...(!hasVideo
      ? { edit: '需要一段源视频，可附加参考图' }
      : {}),
  }
  return videoCapabilities(model).modes.map(mode => ({ mode, reason: reasons[mode] }))
}

export function selectVideoMode(model: VideoModelId, images: number, hasVideo: boolean, preferred?: VideoMode): VideoMode | undefined {
  const options = videoModeOptions(model, images, hasVideo)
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
}

export function videoCapabilities(model: VideoModelId): VideoCapabilities {
  const wan = isWanModel(model)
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
    counts,
  }
}

function allowed<Value>(values: readonly Value[], value: unknown, fallback: Value): Value {
  return values.find(candidate => candidate === value) ?? fallback
}

export function normalizeVideoSettings(model: VideoModelId, input: Partial<Record<keyof VideoSettings, unknown>> = {}): VideoSettings {
  const options = videoCapabilities(model)
  return {
    aspectRatio: allowed<VideoRatio>(options.ratios, input.aspectRatio, '16:9'),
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
