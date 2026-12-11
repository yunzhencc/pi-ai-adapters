import type { GenerationInput } from '../../../shared/api'
import { creationModes } from '../model/creation-mode'

export async function requestMedia(threadId: string, { mode, ...input }: GenerationInput): Promise<void> {
  const response = await fetch(`/api/${mode}s?sessionId=${encodeURIComponent(threadId)}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(input),
  })
  if (!response.ok) {
    const failure = await response.json().catch(() => null)
    throw new Error(failure?.error || `${creationModes[mode]}失败，请重试。`)
  }
}
