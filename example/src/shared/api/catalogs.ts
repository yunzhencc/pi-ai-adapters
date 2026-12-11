import type { ImageCapabilities, VideoModelId } from '../model'

interface ModelSummary<Id extends string = string> {
  id: Id
  name: string
}

interface ModelCatalog<Model extends ModelSummary> {
  provider: string
  defaultId: Model['id']
  models: readonly Model[]
}

export type AgentCatalog = ModelCatalog<ModelSummary & { acceptsImages: boolean }>

export interface MediaCatalogs {
  image: ModelCatalog<ModelSummary & { capabilities: ImageCapabilities }>
  video: ModelCatalog<ModelSummary<VideoModelId>>
}

export interface StudioCatalogs extends MediaCatalogs {
  agent: AgentCatalog | null
}
