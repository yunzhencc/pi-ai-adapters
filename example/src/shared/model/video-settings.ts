import type { QiniuWanVideoInput, QiniuWanVideoModel } from 'pi-ai-adapters/qiniu'

export type VideoModelId = QiniuWanVideoModel | 'kling-v2-6' | 'kling-v2-5-turbo'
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
