import type { AbstractAgent } from '@ag-ui/client'
import type { ChatMessage, GenerationDetails } from '../../../shared/api'
import type { CreationMode } from './creation-mode'

export interface ConversationRun {
  mode: CreationMode
  messages?: (AbstractAgent['messages'][number] & Pick<ChatMessage, 'documentAttachments' | 'documentPositions' | 'references' | 'referencePositions'>)[]
  generation?: GenerationDetails
  pending: boolean
  revision: number
  error?: string
}
