export interface ImageSettings {
  size: string
  aspectRatio: string
  count: number
}

interface ImageOptions<Value> {
  values: readonly Value[]
  defaultValue: Value
}

export type ImageCapabilities = {
  [Key in keyof ImageSettings]: ImageOptions<ImageSettings[Key]>
}

const ratios = [
  '1:1',
  '9:16',
  '16:9',
  '3:4',
  '4:3',
  '3:2',
  '2:3',
  '21:9',
  '4:5',
  '5:4',
]
const geminiRatios = [
  'auto',
  ...ratios.filter(ratio => ratio !== '21:9'),
]

export function imageCapabilities(model: string): ImageCapabilities {
  const size = {
    values: ['1K', '2K', '4K'],
    defaultValue: '1K',
  }
  const count = {
    values: [1, 2, 4],
    defaultValue: 1,
  }
  if (model.startsWith('bytedance/')) {
    return {
      size: {
        values: ['1K', '1.5K', '2K'],
        defaultValue: '2K',
      },
      aspectRatio: {
        values: ['auto', ...ratios],
        defaultValue: 'auto',
      },
      count,
    }
  }
  if (model.startsWith('openai/')) {
    return {
      size,
      aspectRatio: { values: ratios, defaultValue: '1:1' },
      count,
    }
  }

  return {
    size: model === 'google/nano-banana-2-lite'
      ? {
          ...size,
          values: ['1K'],
        }
      : size,
    aspectRatio: {
      values: model === 'google/nano-banana-2.1'
        ? [
            'auto',
            ...ratios,
            '1:4',
            '4:1',
            '1:8',
            '8:1',
          ]
        : geminiRatios,
      defaultValue: 'auto',
    },
    count,
  }
}

function allowedValue<Value>(field: ImageOptions<Value>, value: unknown): Value {
  return field.values.find(candidate => candidate === value) ?? field.defaultValue
}

export function normalizeImageSettings(capabilities: ImageCapabilities, previous: Partial<Record<keyof ImageSettings, unknown>> = {}): ImageSettings {
  return {
    size: allowedValue(capabilities.size, previous.size),
    aspectRatio: allowedValue(capabilities.aspectRatio, previous.aspectRatio),
    count: allowedValue(capabilities.count, previous.count),
  }
}
