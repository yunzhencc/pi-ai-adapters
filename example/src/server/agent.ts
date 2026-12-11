import type { BaseEvent, RunAgentInput } from '@ag-ui/core'
import type { AgentCatalog } from '../shared/api'
import process from 'node:process'
import { AbstractAgent } from '@ag-ui/client'
import { EventType } from '@ag-ui/core'
import { CopilotRuntime, createCopilotRuntimeHandler } from '@copilotkit/runtime/v2'
import { Observable } from 'rxjs'
import { readSessionMode, trackThreadRun } from './history'
import { createQiniuAgent, qiniuChatModels, resolveQiniuModelId, summarizeQiniuTitle } from './qiniu-chat'

class DemoAgent extends AbstractAgent {
  run(input: RunAgentInput): Observable<BaseEvent> {
    return new Observable<BaseEvent>((subscriber) => {
      const { threadId, runId } = input
      if (readSessionMode(threadId) !== 'agent') {
        subscriber.next({ type: EventType.RUN_ERROR, message: '此对话无法运行 Agent。' })
        subscriber.complete()
        return
      }
      const messageId = crypto.randomUUID()
      const prompt = input.messages.findLast(message => message.role === 'user')?.content
      const excerpt = typeof prompt === 'string'
        ? prompt.slice(0, 120)
        : ''
      const parts = [
        '这是一次 **本地流式演示**。\n\n',
        excerpt
          ? `收到你的想法：${excerpt}\n\n`
          : '',
        '可以先定画面主体、光线和构图，再决定镜头方向。\n\n',
        '如果要从图片延伸成视频，可以先确定一张首帧，然后补充动作和镜头运动。',
      ].join('').match(/[\s\S]{1,6}/gu) ?? []
      subscriber.next({ type: EventType.RUN_STARTED, threadId, runId })
      subscriber.next({ type: EventType.TEXT_MESSAGE_START, messageId, role: 'assistant' })
      let index = 0
      const finish = trackThreadRun(threadId)
      const timer = setInterval(() => {
        const delta = parts[index++]
        if (delta) {
          subscriber.next({ type: EventType.TEXT_MESSAGE_CONTENT, messageId, delta })
          return
        }
        subscriber.next({ type: EventType.TEXT_MESSAGE_END, messageId })
        subscriber.next({ type: EventType.RUN_FINISHED, threadId, runId })
        subscriber.complete()
      }, 45)
      return () => {
        clearInterval(timer)
        finish()
      }
    })
  }
}

const apiKey = process.env.QINIU_API_KEY?.trim()
const defaultQiniuModelId = resolveQiniuModelId('deepseek/deepseek-v4.1-flash-1017')
const modelId = process.env.CHAT_MODEL
  ? resolveQiniuModelId(process.env.CHAT_MODEL)
  : defaultQiniuModelId

export async function summarizeTitle(message: string): Promise<string> {
  return apiKey
    ? summarizeQiniuTitle(apiKey, defaultQiniuModelId, message)
    : ''
}

export const agentModels: AgentCatalog | null = apiKey
  ? {
      provider: '七牛云',
      defaultId: modelId,
      models: qiniuChatModels.map(({ id, name, input }) => ({
        id,
        name,
        acceptsImages: input.includes('image'),
      })),
    }
  : null

const runtime = new CopilotRuntime({
  agents: {
    default: apiKey
      ? createQiniuAgent(apiKey, modelId)
      : new DemoAgent(),
  },
})

export const handleAgent = createCopilotRuntimeHandler({ runtime, basePath: '/api/copilotkit' })
