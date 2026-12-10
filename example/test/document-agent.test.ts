import type { AssistantMessage, TranscriptContext } from '@earendil-works/pi-ai'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { EventType } from '@ag-ui/core'
import { firstValueFrom, toArray } from 'rxjs'
import { it, vi } from 'vitest'
import { claimSessionMode, saveMessage, saveUploadedDocument } from '../src/server/history'
import { createQiniuAgent, qiniuChatModels } from '../src/server/qiniu-chat'

const { streamSimple } = vi.hoisted(() => ({
  streamSimple: vi.fn(),
}))
vi.mock('@earendil-works/pi-ai/api/openai-completions', async importOriginal => ({
  ...await importOriginal<typeof import('@earendil-works/pi-ai/api/openai-completions')>(),
  fetchDeferred: undefined,
  cancelDeferred: undefined,
  streamSimple,
}))

it('inlines short documents, reads long ones in chunks and denies foreign or unattached documents', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'document-agent-'))
  vi.stubEnv('CHAT_DB_PATH', join(dir, 'chat.sqlite'))
  try {
    const model = qiniuChatModels.find(item => item.api === 'openai-completions')!
    const short = { id: 'short', name: 'short.docx', text: '短文档正文' }
    const long = { id: 'long', name: 'long.pdf', text: `${'字'.repeat(5999)}🌊尾段` }
    assert.ok(saveUploadedDocument('thread', short))
    assert.ok(saveUploadedDocument('thread', long))
    assert.ok(saveUploadedDocument('thread', { ...short, id: 'unattached', text: '会话内未提交的正文' }))
    assert.ok(saveUploadedDocument('other', { ...short, id: 'foreign', text: '其他会话的正文' }))
    assert.ok(claimSessionMode('thread', 'agent'))
    assert.ok(saveMessage('thread', {
      id: 'message',
      role: 'user',
      content: '请阅读附件',
      documents: [short.id, long.id],
    }))

    function reply(content: AssistantMessage['content'], stopReason: AssistantMessage['stopReason'] = 'stop'): AssistantMessage {
      return {
        role: 'assistant',
        content,
        api: model.api,
        model: model.id,
        provider: model.provider,
        usage: {
          input: 0,
          output: 0,
          cacheRead: 0,
          cacheWrite: 0,
          totalTokens: 0,
          cost: {
            input: 0,
            output: 0,
            cacheRead: 0,
            cacheWrite: 0,
            total: 0,
          },
        },
        stopReason,
        timestamp: Date.now(),
      }
    }

    const call = (id: string, attachmentId: string, offset: number) => ({
      type: 'toolCall' as const,
      id,
      name: 'read_document',
      arguments: { attachmentId, offset },
    })
    streamSimple.mockImplementationOnce(async function* (_model, context: TranscriptContext) {
      assert.match(JSON.stringify(context), /短文档正文/)
      assert.doesNotMatch(JSON.stringify(context), /尾段/)
      assert.match(JSON.stringify(context), /read_document/)
      yield {
        type: 'done',
        message: reply([
          call('part-one', long.id, 0),
          call('denied', 'foreign', 0),
          call('unattached', 'unattached', 0),
        ], 'toolUse'),
      }
    }).mockImplementationOnce(async function* (_model, context: TranscriptContext) {
      const results = context.messages.filter(message => message.role === 'toolResult')
      assert.equal(results.length, 3)
      assert.equal(results[1]?.isError, true)
      assert.equal(results[2]?.isError, true)
      const chunk = results[0]?.content[0]
      assert.equal(chunk?.type, 'text')
      const { nextOffset, text } = JSON.parse(chunk.text)
      assert.equal(nextOffset, 5999)
      assert.equal(text, '字'.repeat(5999))
      yield {
        type: 'done',
        message: reply([
          call('part-two', long.id, nextOffset),
        ], 'toolUse'),
      }
    }).mockImplementationOnce(async function* (_model, context: TranscriptContext) {
      const result = context.messages.at(-1)
      assert.equal(result?.role, 'toolResult')
      const chunk = result.content[0]
      assert.equal(chunk?.type, 'text')
      assert.deepEqual(JSON.parse(chunk.text), {
        name: long.name,
        offset: 5999,
        text: '🌊尾段',
        nextOffset: null,
      })
      yield { type: 'text_delta', delta: '已阅读两份文档' }
      yield {
        type: 'done',
        message: reply([
          { type: 'text', text: '已阅读两份文档' },
        ]),
      }
    })

    const agent = createQiniuAgent('test-key', model.id)
    const events = await firstValueFrom(agent.run({
      threadId: 'thread',
      runId: 'run',
      state: {},
      messages: [],
      tools: [],
      context: [],
      forwardedProps: {},
    }).pipe(toArray()))
    assert.deepEqual(events.map(event => event.type), [
      EventType.RUN_STARTED,
      EventType.TEXT_MESSAGE_START,
      EventType.TEXT_MESSAGE_CONTENT,
      EventType.TEXT_MESSAGE_END,
      EventType.RUN_FINISHED,
    ], JSON.stringify(events))
    assert.equal(streamSimple.mock.calls.length, 3)
  }
  finally {
    vi.unstubAllEnvs()
    rmSync(dir, { recursive: true, force: true })
  }
})
