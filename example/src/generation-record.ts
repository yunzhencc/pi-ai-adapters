import type { ImageSettings } from './image-settings'
import type { VideoSettings } from './video-settings'

export type GenerationInput = {
  prompt: string
  model: string
  references?: string[]
  referencePositions?: ReferencePosition[]
} & ({
  mode: 'image'
  settings: ImageSettings
} | {
  mode: 'video'
  settings: VideoSettings
})

export const maxGenerationReferences = 4
export const maxReferenceFileBytes = 20 * 1024 * 1024

export interface ReferencePosition {
  offset: number
  referenceIndex: number
}

export function validReferencePositions(prompt: string, references: readonly string[], positions: unknown): positions is ReferencePosition[] {
  if (!Array.isArray(positions))
    return false
  let end = 0
  const seen = new Set<number>()
  for (const position of positions) {
    if (!position || typeof position !== 'object')
      return false
    const { offset, referenceIndex } = position
    if (!Number.isSafeInteger(offset) || offset < end || !Number.isSafeInteger(referenceIndex) || referenceIndex < 0 || referenceIndex >= references.length)
      return false
    const label = `图片${referenceIndex + 1}`
    if (!prompt.startsWith(label, offset))
      return false
    seen.add(referenceIndex)
    end = offset + label.length
  }
  return seen.size === references.length
}

export interface GenerationDetails {
  input: GenerationInput
  modelName: string
}

export interface GenerationArtifact {
  mode: 'image' | 'video'
  file: string
}

export interface ArtifactPreview {
  prompt: string
  details?: GenerationDetails
  artifacts: readonly GenerationArtifact[]
  index: number
}

export function artifactUrl({ mode, file }: GenerationArtifact): string {
  return `/api/${mode}s?file=${encodeURIComponent(file)}`
}

export function generationSummary(input: GenerationInput): string {
  const settings = input.settings
  const ratio = settings.aspectRatio === 'auto' || settings.aspectRatio === 'adaptive'
    ? '自适应'
    : settings.aspectRatio
  const count = `${settings.count}×`
  if (input.mode === 'image')
    return [ratio, input.settings.size, count].join(' · ')
  return [
    ratio,
    input.settings.resolution,
    `${input.settings.duration}s`,
    count,
  ].filter(Boolean).join(' · ')
}
