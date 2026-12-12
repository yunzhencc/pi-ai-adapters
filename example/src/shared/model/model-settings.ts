export type ModelKind = 'image' | 'video'

export interface ModelIdentity {
  provider: string
  modelId: string
}

export interface ModelSetting extends ModelIdentity {
  name: string
  enabled: boolean
}

export type ModelSettings = Record<ModelKind, ModelSetting[]>

export interface ModelSettingsUpdate {
  kind: ModelKind
  models: Omit<ModelSetting, 'name'>[]
}

export function modelIdentityKey(model: ModelIdentity): string {
  return JSON.stringify([model.provider, model.modelId])
}

const providerLabels: Record<string, string> = {
  'qiniu-queue': '七牛云',
  'qiniu-volcengine': '七牛云',
  'volcengine': '火山方舟',
}

export function modelProviderLabel(provider: string): string {
  return Object.hasOwn(providerLabels, provider)
    ? providerLabels[provider]
    : provider
}
