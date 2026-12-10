import type { AbstractAgent } from '@ag-ui/client'
import type { JSONContent } from '@tiptap/react'
import type { CSSProperties, Dispatch, JSX, ReactNode, SetStateAction } from 'react'
import type { VirtuosoHandle } from 'react-virtuoso'
import type { ArtifactPreview, GenerationArtifact, GenerationDetails, GenerationInput } from '../generation-record'
import type { ImageSettings } from '../image-settings'
import type { ChatMessage, ChatThread, ChatThreadPage } from '../server/history'
import type { VideoModelId, VideoSettings } from '../video-settings'
import { CopilotKitProvider, useCopilotKit } from '@copilotkit/react-core/v2'
import { useAgent } from '@copilotkit/react-core/v2/headless'
import { ActionIcon, Button, CopyButton, Group, Menu, ScrollArea, Text, ThemeIcon, Tooltip } from '@mantine/core'
import { useMergedRef } from '@mantine/hooks'
import { ClientOnly, createFileRoute } from '@tanstack/react-router'
import { createServerFn } from '@tanstack/react-start'
import Placeholder from '@tiptap/extension-placeholder'
import { useEditor } from '@tiptap/react'
import StarterKit from '@tiptap/starter-kit'
import { useCallback, useEffect, useEffectEvent, useMemo, useRef, useState } from 'react'
import { Virtuoso } from 'react-virtuoso'
import { Streamdown } from 'streamdown'
import { create } from 'zustand'
import { maxGenerationReferences } from '../generation-record'
import { normalizeImageSettings } from '../image-settings'
import { agentPrompt, clearInlineReferences, generationDocument, generationPrompt, InlineDocument, InlineReference, inlineReferences, promptText, referenceNode } from '../inline-reference'
import { documentFileAccept, uploadReferences } from '../upload-references'
import { useConversationSidebarSize } from '../use-conversation-sidebar-size'
import { isWanModel, normalizeVideoSettings } from '../video-settings'
import { ArtifactDetail } from './-artifact-detail'
import { ConversationSidebar, ConversationTitle } from './-conversation-sidebar'
import { GenerationCard } from './-generation-card'
import { ImageParameters } from './-image-parameters'
import { InlineReferencePreview } from './-inline-reference-preview'
import { UserMessageContent } from './-user-message-content'
import { VideoModeMenu, VideoParameters } from './-video-parameters'

const modeKeys = ['agent', 'video', 'image'] as const
const generationModes = ['video', 'image'] as const

const creationModes = {
  agent: 'Agent',
  video: '视频生成',
  image: '图片生成',
} as const

type CreationMode = keyof typeof creationModes

const modePaths = {
  agent: 'M5 5h14a2 2 0 0 1 2 2v7a2 2 0 0 1-2 2H9l-5 4v-4a2 2 0 0 1-1-2V7a2 2 0 0 1 2-2Zm3 6h.01m4 0h.01m4 0h.01',
  video: 'M5 4h14a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2Zm5 4 6 4-6 4Z',
  image: 'M5 4h14a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2Zm-2 12 5-5 4 4 3-3 6 6M16 8h.01',
  model: 'M5 8v8m5-11v14m5-10v6m4-9v12',
  check: 'm5 12 4 4L19 6',
  plus: 'M12 4v16M4 12h16',
  copy: 'M8 16H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v3M10 8h9a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2h-9a2 2 0 0 1-2-2v-9a2 2 0 0 1 2-2Z',
  chevron: 'm7 10 5 5 5-5',
  send: 'M12 19V5m-6 6 6-6 6 6',
}

function ComposerIcon({ name, size = 16 }: { name: keyof typeof modePaths, size?: number }): JSX.Element {
  return (
    <svg aria-hidden="true" width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.65" strokeLinecap="round" strokeLinejoin="round">
      <path d={modePaths[name]} />
    </svg>
  )
}

const useComposer = create<{ hasText: boolean, references: string[] }>(() => ({ hasText: false, references: [] }))

function CreationModeMenu({ mode, savedMode, disabled, onChange }: {
  mode: CreationMode
  savedMode: CreationMode | null
  disabled: boolean
  onChange: (mode: CreationMode) => void
}): JSX.Element {
  const selected = creationModes[mode]
  if (savedMode === 'agent') {
    return (
      <Group component="span" gap={4} wrap="nowrap" className="mode-label" aria-label="创作模式：Agent">
        <ComposerIcon name="agent" size={18} />
        Agent
      </Group>
    )
  }

  const options = savedMode === null
    ? modeKeys
    : generationModes
  return (
    <Menu position="top-start" width={200} radius={12} shadow="md" offset={8} alignItemsLabels="none">
      <Menu.Target>
        <Button
          type="button"
          variant="default"
          size="compact-md"
          className="mode"
          aria-label={`创作模式：${selected}`}
          disabled={disabled}
          leftSection={<ComposerIcon name={mode} size={18} />}
          rightSection={<ComposerIcon name="chevron" size={12} />}
        >
          {selected}
        </Button>
      </Menu.Target>
      <Menu.Dropdown className="mode-dropdown" aria-label="创作模式">
        <Menu.Label>创作模式</Menu.Label>
        <Menu.RadioGroup value={mode}>
          {options.map(value => (
            <Menu.RadioItem
              key={value}
              value={value}
              closeMenuOnClick
              styles={{
                itemIndicator: { display: 'none' },
              }}
              rightSection={value === mode && <ComposerIcon name="check" size={16} />}
              onChange={() => onChange(value)}
            >
              <Group gap={8} wrap="nowrap">
                <ComposerIcon name={value} />
                {creationModes[value]}
              </Group>
            </Menu.RadioItem>
          ))}
        </Menu.RadioGroup>
      </Menu.Dropdown>
    </Menu>
  )
}

const getCreationModels = createServerFn({ method: 'GET' }).handler(async () => {
  const [{ agentModels }, { mediaModels }] = await Promise.all([
    import('../server/agent'),
    import('../server/media'),
  ])
  return { agent: agentModels, ...mediaModels }
})

export const Route = createFileRoute('/')({
  loader: () => getCreationModels(),
  component: Playground,
})

function Playground(): JSX.Element {
  const shell = useRef<HTMLElement>(null)
  const sidebar = useConversationSidebarSize()
  const shellRef = useMergedRef(shell, sidebar.ref)

  useEffect(() => {
    const viewport = window.visualViewport
    const element = shell.current
    if (!viewport || !element)
      return

    const fitViewport = (): void => {
      element.style.setProperty('--visible-height', `${viewport.height}px`)
      element.style.setProperty('--visible-top', `${viewport.offsetTop}px`)
    }

    fitViewport()
    viewport.addEventListener('resize', fitViewport)
    viewport.addEventListener('scroll', fitViewport)
    return () => {
      viewport.removeEventListener('resize', fitViewport)
      viewport.removeEventListener('scroll', fitViewport)
    }
  }, [])

  return (
    <main ref={shellRef} className="playground-shell" style={{ '--conversation-sidebar-width': `${sidebar.width}px` } as CSSProperties}>
      <ClientOnly fallback={<div className="loading">正在打开对话…</div>}>
        <CopilotKitProvider runtimeUrl="/api/copilotkit" enableInspector={false}>
          <Conversation resizeHandle={sidebar.handle} />
        </CopilotKitProvider>
      </ClientOnly>
    </main>
  )
}

interface ConversationHistory {
  title?: string
  before?: number | null
  generations?: Record<string, GenerationDetails>
  messages: ChatMessage[]
  mode: CreationMode | null
}

class HistoryError extends Error {
  constructor(readonly status: number, message: string) {
    super(message)
  }
}

async function historyRequest(method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE', threadId?: string, input?: ChatMessage | { mode: CreationMode } | { title: string }, page?: { before?: number }): Promise<Response> {
  const url = threadId
    ? `/api/history?sessionId=${encodeURIComponent(threadId)}`
    : '/api/history'
  const response = await fetch(page
    ? `${url}&page=1${page.before === undefined
      ? ''
      : `&before=${page.before}`}`
    : url, {
    method,
    headers: input
      ? { 'Content-Type': 'application/json' }
      : undefined,
    body: input
      ? JSON.stringify(input)
      : undefined,
  })
  if (!response.ok) {
    const failure = await response.json().catch(() => null)
    throw new HistoryError(response.status, failure?.error || (method === 'PUT'
      ? '切换创作模式失败，请重试。'
      : '无法访问本地对话记录'))
  }
  return response
}

async function requestMedia(threadId: string, { mode, ...input }: GenerationInput): Promise<void> {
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

interface ConversationRun {
  mode: CreationMode
  messages?: (AbstractAgent['messages'][number] & Pick<ChatMessage, 'documentAttachments' | 'documentPositions' | 'references' | 'referencePositions'>)[]
  generation?: GenerationDetails
  pending: boolean
  revision: number
  error?: string
}

const commonImages = 'image/png,image/jpeg,image/webp'
const filePickerAccept = {
  agent: `${commonImages},${documentFileAccept}`,
  image: `${commonImages},image/gif,image/avif`,
  video: commonImages,
}
const uploadLabels = { agent: '上传附件', image: '上传参考图', video: '上传参考图' }

const timelineComponents = {
  Header: ({ context }: { context: { header: ReactNode } }) => context.header,
  Footer: ({ context }: { context: { footer: ReactNode } }) => context.footer,
}

function groupGenerationMessages(messages: readonly ChatMessage[]): {
  groups: Map<string, GenerationArtifact[]>
  children: Set<string>
} {
  const groups = new Map<string, GenerationArtifact[]>()
  const children = new Set<string>()
  let promptId: string | undefined
  for (const message of messages) {
    if (message.role === 'user') {
      promptId = message.id
      continue
    }
    if (!promptId || (!message.image && !message.video)) {
      promptId = undefined
      continue
    }
    const artifact: GenerationArtifact = message.video
      ? { mode: 'video', file: message.video }
      : { mode: 'image', file: message.image! }
    const group = groups.get(promptId) ?? []
    group.push(artifact)
    groups.set(promptId, group)
    children.add(message.id)
  }
  return { groups, children }
}

function quoteRestriction(mode: CreationMode, model: VideoModelId, busy: boolean): string | undefined {
  if (busy)
    return '任务处理中'
  if (mode === 'agent')
    return '生成模式下可引用图片'
  if (mode === 'video' && !isWanModel(model))
    return '切换到 Wan 模型后可引用图片'
}

function sessionIdFromUrl(): string | null {
  return new URLSearchParams(window.location.search).get('sessionId') || null
}

function useConversationHistory(threadId: string, restored: boolean, activeThread: { current: string }): {
  historyMessages: ChatMessage[]
  generations: Record<string, GenerationDetails>
  older: number | null
  olderStatus: 'idle' | 'loading' | 'error'
  firstItemIndex: number
  loadOlder: () => Promise<void>
  resetOlder: () => void
  installHistory: (page: Omit<ConversationHistory, 'mode'>, threadId: string) => void
} {
  const [historyMessages, setHistoryMessages] = useState<ChatMessage[]>([])
  const [generations, setGenerations] = useState<Record<string, GenerationDetails>>({})
  const [older, setOlder] = useState<number | null>(null)
  const [olderStatus, setOlderStatus] = useState<'idle' | 'loading' | 'error'>('idle')
  const [firstItemIndex, setFirstItemIndex] = useState(1_000_000)
  const historyThread = useRef<string | undefined>(undefined)
  const olderRequest = useRef<symbol | undefined>(undefined)

  function resetOlder(): void {
    olderRequest.current = undefined
    setOlderStatus('idle')
  }

  function installHistory(page: Omit<ConversationHistory, 'mode'>, id: string): void {
    const { messages, generations, before } = page
    const sameThread = historyThread.current === id
    historyThread.current = id
    if (!sameThread) {
      setHistoryMessages(messages)
      setGenerations(generations ?? {})
      setOlder(before ?? null)
      setFirstItemIndex(1_000_000)
      return
    }
    const incoming = new Map(messages.map(message => [message.id, message]))
    setHistoryMessages((current) => {
      const previous = new Set(current.map(message => message.id))
      return [
        ...current.map(message => incoming.get(message.id) ?? message),
        ...messages.filter(message => !previous.has(message.id)),
      ]
    })
    setGenerations(current => ({
      ...current,
      ...generations,
    }))
  }

  async function loadOlder(): Promise<void> {
    if (!restored || older === null || olderRequest.current)
      return
    const request = Symbol('older messages')
    const isCurrent = (): boolean => activeThread.current === threadId && olderRequest.current === request
    olderRequest.current = request
    setOlderStatus('loading')
    try {
      const response = await historyRequest('GET', threadId, undefined, { before: older })
      const { messages, generations, before } = await response.json() as ConversationHistory
      if (!isCurrent())
        return
      const shown = new Set(historyMessages.map(message => message.id))
      const prepended = messages.filter(message => !shown.has(message.id))
      const { children } = groupGenerationMessages(prepended)
      setFirstItemIndex(index => index - prepended.length + children.size)
      setHistoryMessages(current => [
        ...prepended,
        ...current,
      ])
      setGenerations(current => ({
        ...generations,
        ...current,
      }))
      setOlder(before ?? null)
      setOlderStatus('idle')
    }
    catch {
      if (isCurrent())
        setOlderStatus('error')
    }
    finally {
      if (olderRequest.current === request)
        olderRequest.current = undefined
    }
  }

  return {
    historyMessages,
    generations,
    older,
    olderStatus,
    firstItemIndex,
    loadOlder,
    resetOlder,
    installHistory,
  }
}

function useThreadList(): {
  threads: ChatThread[]
  setThreads: Dispatch<SetStateAction<ChatThread[]>>
  pageStatus: 'idle' | 'loading' | 'error' | 'done'
  nextCursor: string | null | undefined
  loadMore: () => void
  removeThread: (id: string) => void
} {
  const [threads, setThreads] = useState<ChatThread[]>([])
  const [pageStatus, setPageStatus] = useState<'idle' | 'loading' | 'error' | 'done'>('loading')
  const [nextCursor, setNextCursor] = useState<string | null>()
  const cursor = useRef<string | null | undefined>(undefined)
  const pending = useRef<AbortController | undefined>(undefined)
  const removed = useRef(new Set<string>())

  const loadMore = useCallback((): void => {
    if (pending.current || cursor.current === null)
      return
    const request = new AbortController()
    pending.current = request
    setPageStatus('loading')
    const query = cursor.current === undefined
      ? ''
      : `?cursor=${encodeURIComponent(cursor.current)}`
    void fetch(`/api/history${query}`, { signal: request.signal })
      .then((response) => {
        if (!response.ok)
          throw new Error('无法读取最近对话。')
        return response.json() as Promise<ChatThreadPage>
      })
      .then(({ sessions, nextCursor, hasMore }) => {
        if (request.signal.aborted)
          return
        if (hasMore && (!nextCursor || nextCursor === cursor.current))
          throw new Error('无效的会话列表游标。')
        cursor.current = nextCursor
        setNextCursor(nextCursor)
        setThreads((items) => {
          const known = new Set(items.map(item => item.id))
          return [
            ...items,
            ...sessions.filter(thread => !known.has(thread.id) && !removed.current.has(thread.id)),
          ]
        })
        setPageStatus(hasMore ? 'idle' : 'done')
      })
      .catch(() => {
        if (!request.signal.aborted)
          setPageStatus('error')
      })
      .finally(() => {
        if (pending.current === request)
          pending.current = undefined
      })
  }, [])

  useEffect(() => {
    loadMore()
    return () => {
      pending.current?.abort()
      pending.current = undefined
    }
  }, [loadMore])

  function removeThread(id: string): void {
    removed.current.add(id)
    setThreads(items => items.filter(item => item.id !== id))
  }

  return {
    threads,
    setThreads,
    pageStatus,
    nextCursor,
    loadMore,
    removeThread,
  }
}

function Conversation({ resizeHandle }: { resizeHandle: ReturnType<typeof useConversationSidebarSize>['handle'] }): JSX.Element {
  const catalogs = Route.useLoaderData()
  const [selectedModels, setSelectedModels] = useState<Partial<Record<CreationMode, string>>>({})
  const { agent, isReady } = useAgent({ agentId: 'default' })
  const { copilotkit } = useCopilotKit()
  const [threadId, setThreadId] = useState<string>(() => sessionIdFromUrl() ?? window.history.state?.draftThreadId ?? crypto.randomUUID())
  const draftThreads = useRef(new Set<string>(sessionIdFromUrl()
    ? []
    : [threadId]))
  const activeThread = useRef(threadId)
  const restoredDrafts = useRef(new Map<string, JSONContent>())
  const manualTitles = useRef(new Set<string>())
  const runs = useRef(new Map<string, ConversationRun>())
  const [conversationRuns, setConversationRuns] = useState<ReadonlyMap<string, ConversationRun>>(() => new Map())
  const activeRun = conversationRuns.get(threadId)
  const historyKey = `${threadId}:${activeRun?.revision ?? 0}`
  const [restoredHistory, setRestoredHistory] = useState<string>()
  const [visibleHistoryThread, setVisibleHistoryThread] = useState<string>()
  const { threads, setThreads, pageStatus, nextCursor, loadMore, removeThread } = useThreadList()
  const [openedTitle, setOpenedTitle] = useState<{ id: string, title: string }>()
  const conversationTitle = threads.find(thread => thread.id === threadId)?.title
    ?? (openedTitle?.id === threadId
      ? openedTitle.title
      : '新对话')
  const restored = restoredHistory === historyKey
  const showingHistory = visibleHistoryThread === threadId
  const [navigationBusy, setNavigationBusy] = useState(false)
  const filePicker = useRef<HTMLInputElement>(null)
  const upload = useRef<AbortController | null>(null)
  const [uploading, setUploading] = useState(false)
  useEffect(() => () => upload.current?.abort(), [])
  const busy = uploading || navigationBusy || activeRun?.pending === true
  const [error, setError] = useState('')
  const hasText = useComposer(state => state.hasText)
  const [draftMode, setDraftMode] = useState<CreationMode>('agent')
  const [savedMode, setSavedMode] = useState<CreationMode | null>(null)
  const mode = savedMode ?? draftMode
  const modelCatalog = catalogs[mode]
  const modelId = selectedModels[mode] ?? modelCatalog?.defaultId
  const model = modelCatalog?.models.find(item => item.id === modelId)
  const imageModel = catalogs.image.models.find(item => item.id === (selectedModels.image ?? catalogs.image.defaultId))
  const [imageDraft, setImageSettings] = useState<Partial<ImageSettings>>({})
  const imageSettings = imageModel && normalizeImageSettings(imageModel.capabilities, imageDraft)
  const videoModel = catalogs.video.models.find(item => item.id === selectedModels.video)?.id ?? catalogs.video.defaultId
  const references = useComposer(state => state.references)
  const [videoDraft, setVideoSettings] = useState<Partial<VideoSettings>>({})
  const videoSettings = normalizeVideoSettings(videoModel, videoDraft)
  const [artifactPreview, setArtifactPreview] = useState<ArtifactPreview>()
  const artifactTrigger = useRef<HTMLButtonElement>(null)
  const { historyMessages, generations, older, olderStatus, firstItemIndex, loadOlder, resetOlder, installHistory }
    = useConversationHistory(threadId, restored, activeThread)
  const resetOlderRequest = useEffectEvent(resetOlder)
  const installLatestHistory = useEffectEvent(installHistory)
  const timeline = useRef<VirtuosoHandle>(null)
  const operating = useRef(false)
  const editor = useEditor({
    extensions: [
      StarterKit.configure({
        heading: false,
        blockquote: false,
        codeBlock: false,
        horizontalRule: false,
        bulletList: false,
        orderedList: false,
      }),
      InlineReference,
      InlineDocument,
      Placeholder.configure({ placeholder: '描述你的想法，开始创作' }),
    ],
    immediatelyRender: false,
    editorProps: {
      attributes: { 'aria-label': '创作提示词', 'role': 'textbox', 'aria-multiline': 'true' },
      handleKeyDown: (view, event) => {
        if (event.key !== 'Enter' || event.shiftKey || event.altKey
          || event.isComposing || view.composing || event.keyCode === 229) {
          return false
        }
        if (!event.repeat)
          view.dom.closest('form')?.requestSubmit()
        return true
      },
    },
    onCreate: () => useComposer.setState({ hasText: false, references: [] }),
    onUpdate: ({ editor }) => useComposer.setState({
      hasText: Boolean(promptText(editor)),
      references: inlineReferences(editor),
    }),
  })

  const recoverDeletedThread = useEffectEvent((id: string) => {
    if (activeThread.current === id)
      forgetThread(id)
  })

  useEffect(() => {
    if (!isReady)
      return
    let active = true
    resetOlderRequest()
    void historyRequest('GET', threadId, undefined, {})
      .then(response => response.json() as Promise<ConversationHistory>)
      .then(({ messages, mode, generations, before, title }) => {
        if (active) {
          if (messages.length > 0)
            publishThread(threadId)
          installLatestHistory({ messages, generations, before }, threadId)
          setOpenedTitle({ id: threadId, title: title ?? '新对话' })
          setSavedMode(mode)
          setDraftMode(runs.current.get(threadId)?.mode ?? 'agent')
          setVisibleHistoryThread(threadId)
          setRestoredHistory(historyKey)
        }
      })
      .catch((cause) => {
        if (!active)
          return
        if (cause instanceof HistoryError && cause.status === 410)
          recoverDeletedThread(threadId)
        else
          setError('无法读取本地对话，请刷新页面重试。')
      })
    return () => {
      active = false
    }
  }, [historyKey, isReady, threadId])

  const messages = showingHistory
    ? [
        ...historyMessages,
        ...(activeRun?.messages ?? []).filter(message => message.role === 'user' || message.role === 'assistant'),
      ]
    : []
  const latest = messages.at(-1)
  const historyById = useMemo(() => new Map(historyMessages.map(message => [message.id, message])), [historyMessages])
  const grouped = useMemo(() => groupGenerationMessages(historyMessages), [historyMessages])
  const timelineMessages = messages.filter(message => !grouped.children.has(message.id))
  const agentAcceptsImages = catalogs.agent?.models.find(item => item.id === modelId)?.acceptsImages
  const agentImageRestricted = mode === 'agent' && !agentAcceptsImages
    && (references.length > 0 || historyMessages.some(message => message.references?.length))
  const quoteUnavailable = quoteRestriction(mode, videoModel, busy || !restored)
  const visibleGeneration = showingHistory ? activeRun?.generation : undefined

  async function recoverMode(): Promise<void> {
    await historyRequest('GET', threadId, undefined, {})
      .then(response => response.json() as Promise<ConversationHistory>)
      .then(({ mode }) => {
        if (threadId === activeThread.current)
          setSavedMode(mode)
      })
      .catch(() => {})
  }

  async function changeMode(nextMode: CreationMode): Promise<boolean> {
    if (!restored || operating.current || runs.current.get(threadId)?.pending)
      return false
    if (mode === nextMode)
      return true
    if (savedMode === null) {
      setDraftMode(nextMode)
      return true
    }
    if (savedMode === 'agent' || nextMode === 'agent')
      return false
    operating.current = true
    setNavigationBusy(true)
    setError('')
    try {
      await historyRequest('PUT', threadId, { mode: nextMode })
      if (threadId !== activeThread.current)
        return false
      setSavedMode(nextMode)
      return true
    }
    catch (cause) {
      setError(cause instanceof Error
        ? cause.message
        : '切换创作模式失败，请重试。')
      await recoverMode()
      return false
    }
    finally {
      operating.current = false
      setNavigationBusy(false)
    }
  }

  function selectModel(id: string): void {
    setSelectedModels(items => ({ ...items, [mode]: id }))
    if (mode === 'image') {
      const selected = catalogs.image.models.find(item => item.id === id)
      if (selected)
        setImageSettings(previous => normalizeImageSettings(selected.capabilities, previous))
    }
    if (mode === 'video') {
      const selected = catalogs.video.models.find(item => item.id === id)
      if (selected)
        setVideoSettings(previous => normalizeVideoSettings(selected.id, previous))
    }
  }

  function rememberThread(id: string, prompt: string): void {
    setThreads((items) => {
      const existing = items.find(item => item.id === id)
      return [
        existing ?? {
          id,
          title: openedTitle?.id === id && historyMessages.length > 0
            ? openedTitle.title
            : prompt.replace(/\s+/g, ' ').slice(0, 60),
        },
        ...items.filter(item => item.id !== id),
      ]
    })
  }

  function updateRun(id: string, run: ConversationRun): void {
    runs.current.set(id, run)
    setConversationRuns(new Map(runs.current))
  }

  function clearSubmittedDraft(submitted: JSONContent | undefined): void {
    const snapshot = JSON.stringify(submitted)
    if (JSON.stringify(restoredDrafts.current.get(threadId)) === snapshot)
      restoredDrafts.current.delete(threadId)
    if (editor && activeThread.current === threadId && JSON.stringify(editor.getJSON()) === snapshot)
      editor.commands.clearContent()
  }

  function quoteImage(file: string): void {
    if (!editor || !restored || busy)
      return
    const files = inlineReferences(editor)
    if (files.includes(file)) {
      editor.commands.focus()
      return
    }
    if (files.length >= maxGenerationReferences) {
      setError(`最多引用 ${maxGenerationReferences} 张图片。`)
      return
    }
    setError('')
    editor.chain().focus().setTextSelection(editor.state.selection.to).insertContent(referenceNode(file)).run()
  }

  async function addLocalFiles(files: File[]): Promise<void> {
    if (!files.length || !editor || upload.current || busy || !restored || (mode !== 'agent' && quoteUnavailable)) {
      return
    }
    const controller = new AbortController()
    upload.current = controller
    setUploading(true)
    setError('')
    try {
      await uploadReferences(editor, files, threadId, mode, controller)
    }
    catch (cause) {
      if (!controller.signal.aborted) {
        setError(cause instanceof Error
          ? cause.message
          : '附件上传失败。')
      }
    }
    finally {
      if (upload.current === controller) {
        upload.current = null
        setUploading(false)
      }
    }
  }

  function currentGeneration(generationMode: 'image' | 'video'): GenerationDetails | undefined {
    const selected = catalogs[generationMode].models.find(item => item.id === selectedModels[generationMode])
      ?? catalogs[generationMode].models.find(item => item.id === catalogs[generationMode].defaultId)
    if (!selected || !editor)
      return
    const content = generationPrompt(editor.getJSON())
    const model = selected.id
    const modelName = selected.name
    if (generationMode === 'video') {
      return {
        modelName,
        input: {
          mode: generationMode,
          ...content,
          model,
          settings: videoSettings,
        },
      }
    }
    if (imageSettings) {
      return {
        modelName,
        input: {
          mode: generationMode,
          ...content,
          model,
          settings: imageSettings,
        },
      }
    }
  }

  async function sendMedia(generation: GenerationDetails, clearDraft: boolean): Promise<void> {
    if (runs.current.get(threadId)?.pending)
      return
    const submittedDraft = editor?.getJSON()
    const { mode, prompt } = generation.input
    const revision = runs.current.get(threadId)?.revision ?? 0
    updateRun(threadId, {
      mode,
      pending: true,
      revision,
      generation,
    })
    rememberThread(threadId, prompt)
    setError('')
    let error: string | undefined
    try {
      await requestMedia(threadId, generation.input)
      publishThread(threadId)
      if (clearDraft)
        clearSubmittedDraft(submittedDraft)
    }
    catch (cause) {
      error = cause instanceof Error
        ? cause.message
        : '生成失败，请重试。'
    }
    finally {
      updateRun(threadId, {
        mode,
        pending: false,
        revision: revision + 1,
        error,
        generation: error ? generation : undefined,
      })
    }
  }

  async function editGeneration({ input }: GenerationDetails): Promise<void> {
    if (!await changeMode(input.mode) || activeThread.current !== threadId)
      return
    const selected = catalogs[input.mode].models.find(item => item.id === input.model)
    setSelectedModels(items => ({ ...items, [input.mode]: selected?.id }))
    if (input.mode === 'image')
      setImageSettings(input.settings)
    else
      setVideoSettings(input.settings)
    editor?.commands.setContent(generationDocument(input))
    editor?.commands.focus('end')
  }

  async function retryGeneration(generation: GenerationDetails): Promise<void> {
    if (await changeMode(generation.input.mode) && activeThread.current === threadId)
      await sendMedia(generation, false)
  }

  function requestTitle(id: string, messageId: string): void {
    void fetch(`/api/history?sessionId=${encodeURIComponent(id)}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ messageId }),
      signal: AbortSignal.timeout(10_000),
    }).then(async (response) => {
      if (response.status !== 200)
        return
      const { title } = await response.json()
      if (typeof title === 'string' && !manualTitles.current.has(id)) {
        setThreads(items => items.map(item => item.id === id
          ? { ...item, title }
          : item))
      }
    }).catch(() => {})
  }

  async function sendAgent(): Promise<void> {
    if (!editor)
      return
    const submittedDraft = editor.getJSON()
    const { prompt: content, documentPositions, documentAttachments, ...attachments } = agentPrompt(submittedDraft)
    const revision = runs.current.get(threadId)?.revision ?? 0
    const run = { mode: 'agent', pending: true, revision } as const
    updateRun(threadId, run)
    rememberThread(threadId, content)
    setError('')
    let error: string | undefined
    try {
      // Keep the runtime transport but isolate message and run state per conversation.
      const sessionAgent: AbstractAgent = agent.clone()
      sessionAgent.threadId = threadId
      const context = older === null
        ? historyMessages
        : (await (await historyRequest('GET', threadId)).json() as ConversationHistory).messages
      sessionAgent.setMessages(context)
      const previousIds = new Set(context.map(message => message.id))
      const user = {
        id: crypto.randomUUID(),
        role: 'user',
        content,
        ...attachments,
        ...(documentAttachments.length > 0 && {
          documents: documentAttachments.map(document => document.id),
          documentPositions,
        }),
      } as const
      await historyRequest('POST', threadId, user)
      publishThread(threadId)
      clearSubmittedDraft(submittedDraft)
      if (catalogs.agent && !context.some(message => message.role === 'user'))
        requestTitle(threadId, user.id)

      const submittedUser = { ...user, documentAttachments }
      sessionAgent.addMessage(submittedUser)
      updateRun(threadId, {
        ...run,
        messages: sessionAgent.messages.filter(message => !previousIds.has(message.id)),
      })
      const subscription = sessionAgent.subscribe({
        onMessagesChanged: ({ messages }) => updateRun(threadId, {
          ...run,
          messages: messages.filter(message => !previousIds.has(message.id)),
        }),
        onRunFailed: ({ error: cause }) => { error = cause.message },
        onRunErrorEvent: ({ event }) => { error = event.message },
      })
      try {
        await copilotkit.runAgent({
          agent: sessionAgent,
          forwardedProps: { modelId: model?.id },
        })
      }
      finally {
        subscription.unsubscribe()
        for (const message of sessionAgent.messages) {
          if (message.role === 'assistant' && message.content?.trim() && !previousIds.has(message.id))
            await historyRequest('POST', threadId, { id: message.id, role: 'assistant', content: message.content })
        }
      }
    }
    catch (cause) {
      error = cause instanceof Error
        ? cause.message
        : '生成失败，请重试。'
    }
    finally {
      updateRun(threadId, {
        mode: 'agent',
        pending: false,
        revision: revision + 1,
        error,
      })
    }
  }

  async function send(): Promise<void> {
    const content = editor && promptText(editor)
    if (!content || !restored || upload.current || operating.current || runs.current.get(threadId)?.pending)
      return
    if (mode === 'agent') {
      if (agentImageRestricted) {
        setError('此对话包含参考图，请切换到支持图片的 Agent 模型。')
        return
      }
      await sendAgent()
    }
    else {
      const generation = currentGeneration(mode)
      if (generation)
        await sendMedia(generation, true)
    }
  }

  function closeArtifact(restoreFocus = true): void {
    setArtifactPreview(undefined)
    if (restoreFocus)
      requestAnimationFrame(() => artifactTrigger.current?.focus())
  }

  function writeThreadUrl(id: string, navigation: 'push' | 'replace'): void {
    const url = new URL(window.location.href)
    const state = { ...window.history.state }
    if (draftThreads.current.has(id)) {
      url.searchParams.delete('sessionId')
      state.draftThreadId = id
    }
    else {
      url.searchParams.set('sessionId', id)
      delete state.draftThreadId
    }
    if (navigation === 'push')
      window.history.pushState(state, '', url)
    else
      window.history.replaceState(state, '', url)
  }

  function publishThread(id: string): void {
    if (draftThreads.current.delete(id) && id === activeThread.current)
      writeThreadUrl(id, 'replace')
  }

  function newThread(navigation: 'push' | 'replace' = 'push'): void {
    if (navigation === 'push' && operating.current)
      return
    const id = crypto.randomUUID()
    draftThreads.current.add(id)
    selectThread(id, navigation)
  }

  function selectThread(id: string, navigation: 'push' | 'replace' | 'pop' = 'push'): void {
    if (id === activeThread.current || (navigation === 'push' && operating.current))
      return
    if (navigation === 'push' && !sessionIdFromUrl() && !window.history.state?.draftThreadId)
      writeThreadUrl(activeThread.current, 'replace')
    upload.current?.abort()
    upload.current = null
    setUploading(false)
    closeArtifact(false)
    setError('')
    const draft = editor?.getJSON()
    if (editor && draft && !editor.isEmpty)
      restoredDrafts.current.set(activeThread.current, draft)
    else
      restoredDrafts.current.delete(activeThread.current)
    activeThread.current = id
    editor?.commands.setContent(restoredDrafts.current.get(id) ?? '')
    if (navigation !== 'pop')
      writeThreadUrl(id, navigation)
    setRestoredHistory(undefined)
    setThreadId(id)
  }

  const restoreNavigation = useEffectEvent(() => {
    const sessionId = sessionIdFromUrl()
    if (sessionId) {
      selectThread(sessionId, 'pop')
    }
    else {
      const id: string = window.history.state?.draftThreadId ?? crypto.randomUUID()
      draftThreads.current.add(id)
      selectThread(id, 'pop')
    }
  })

  useEffect(() => {
    window.addEventListener('popstate', restoreNavigation)
    return () => window.removeEventListener('popstate', restoreNavigation)
  }, [])

  async function renameThread(id: string, title: string): Promise<void> {
    const response = await historyRequest('PATCH', id, { title })
    const saved: { title: string } = await response.json()
    manualTitles.current.add(id)
    setThreads(items => items.map(item => item.id === id
      ? { ...item, title: saved.title }
      : item))
  }

  function forgetThread(id: string): void {
    if (id === activeThread.current)
      newThread('replace')
    draftThreads.current.delete(id)
    restoredDrafts.current.delete(id)
    manualTitles.current.delete(id)
    runs.current.delete(id)
    setConversationRuns(new Map(runs.current))
    removeThread(id)
  }

  async function deleteThread(id: string): Promise<void> {
    if (runs.current.get(id)?.pending)
      throw new Error('任务进行中，请在完成后删除对话。')
    try {
      await historyRequest('DELETE', id)
    }
    catch (cause) {
      // A failed first submission can leave a sidebar row without a saved conversation.
      if (!(cause instanceof HistoryError && cause.status === 404))
        throw cause
    }
    forgetThread(id)
  }

  function renderTimelineHeader(): ReactNode {
    if (older === null)
      return null
    return (
      <div className="conversation-column timeline-status">
        {olderStatus === 'loading'
          ? <span role="status">正在加载更早的对话…</span>
          : (
              <Button variant="subtle" onClick={() => void loadOlder()}>
                {olderStatus === 'error'
                  ? '加载失败，重试'
                  : '加载更早的对话'}
              </Button>
            )}
      </div>
    )
  }

  function renderTimelineFooter(): JSX.Element {
    return (
      <div className="conversation-column">
        {visibleGeneration && (
          <GenerationCard
            prompt={visibleGeneration.input.prompt}
            details={visibleGeneration}
            artifacts={[]}
            pending={activeRun?.pending}
            error={activeRun?.error}
            disabled={busy || !restored}
            onEdit={() => void editGeneration(visibleGeneration)}
            onRetry={() => void retryGeneration(visibleGeneration)}
          />
        )}
        {activeRun?.mode === 'agent' && activeRun.pending && latest?.role !== 'assistant' && <p className="working" role="status">正在生成回复…</p>}
      </div>
    )
  }

  return (
    <>
      <ConversationSidebar
        resizeHandle={resizeHandle}
        threads={threads}
        pageStatus={pageStatus}
        nextCursor={nextCursor}
        onLoadMore={loadMore}
        current={threadId}
        title={conversationTitle}
        busy={navigationBusy}
        running={conversationRuns}
        onSelect={selectThread}
        onRename={renameThread}
        onDelete={deleteThread}
        onNew={newThread}
      />
      <div className="playground" data-has-messages={messages.length > 0 || !!visibleGeneration || undefined}>
        <header className="desktop-conversation-bar">
          <ConversationTitle title={conversationTitle} />
        </header>
        <section
          className="timeline"
          inert={!!artifactPreview}
          aria-label="对话记录"
          tabIndex={0}
          data-empty={restored && messages.length === 0 && !visibleGeneration
            ? true
            : undefined}
        >
          {showingHistory && (
            <Virtuoso
              key={threadId}
              ref={timeline}
              className="timeline-viewport"
              style={{ height: '100%' }}
              data={timelineMessages}
              computeItemKey={(_, message) => message.id}
              firstItemIndex={firstItemIndex}
              initialTopMostItemIndex={{ index: 'LAST', align: 'end' }}
              followOutput
              totalListHeightChanged={() => timeline.current?.autoscrollToBottom()}
              startReached={() => {
                if (olderStatus === 'idle')
                  void loadOlder()
              }}
              components={timelineComponents}
              context={{
                header: renderTimelineHeader(),
                footer: renderTimelineFooter(),
              }}
              itemContent={(_, message) => {
                const artifacts = grouped.groups.get(message.id)
                if (artifacts && message.role === 'user' && typeof message.content === 'string') {
                  const generation = Object.hasOwn(generations, message.id)
                    ? generations[message.id]
                    : undefined
                  return (
                    <div className="conversation-column timeline-item">
                      <GenerationCard
                        key={message.id}
                        prompt={message.content}
                        details={generation}
                        artifacts={artifacts}
                        disabled={busy || !restored}
                        onPreview={(preview, trigger) => {
                          artifactTrigger.current = trigger
                          setArtifactPreview(preview)
                        }}
                        onQuote={quoteImage}
                        quoteUnavailable={quoteUnavailable}
                        onEdit={generation && (() => void editGeneration(generation))}
                        onRetry={generation && (() => void retryGeneration(generation))}
                      />
                    </div>
                  )
                }
                const { image, video } = historyById.get(message.id) ?? {}
                return (
                  <div className="conversation-column timeline-item">
                    <article
                      key={message.id}
                      className={`message ${message.role}`}
                      aria-label={message.role === 'user'
                        ? '你'
                        : '回复'}
                    >
                      {message.role === 'assistant' && (video
                        ? <video className="generated-media" src={`/api/videos?file=${encodeURIComponent(video)}`} aria-label="生成的视频" controls playsInline preload="metadata" />
                        : image
                          ? (
                              <img
                                className="generated-media"
                                src={`/api/images?file=${encodeURIComponent(image)}`}
                                alt="生成的图片"
                              />
                            )
                          : <Streamdown isAnimating={activeRun?.mode === 'agent' && activeRun.pending && latest?.id === message.id}>{message.content ?? ''}</Streamdown>)}
                      {message.role === 'user' && (
                        <div className="user-message">
                          <UserMessageContent message={message} />
                          {typeof message.content === 'string' && message.content && (
                            <CopyButton value={message.content}>
                              {({ copied, copy }) => (
                                <Tooltip
                                  label={copied ? '已复制' : '复制'}
                                >
                                  <ActionIcon
                                    aria-label={copied ? '已复制' : '复制消息'}
                                    className="message-copy"
                                    size={24}
                                    variant="subtle"
                                    color="gray"
                                    onClick={copy}
                                  >
                                    <ComposerIcon name={copied ? 'check' : 'copy'} size={14} />
                                  </ActionIcon>
                                </Tooltip>
                              )}
                            </CopyButton>
                          )}
                        </div>
                      )}
                    </article>
                  </div>
                )
              }}
            />
          )}
          {!showingHistory && !error && <div className="conversation-column loading">正在载入对话…</div>}
        </section>
        <div className="conversation-column composer-wrap" inert={!!artifactPreview}>
          {(error || (!visibleGeneration && activeRun?.error)) && <p className="error" role="alert">{error || activeRun?.error}</p>}
          <form
            className="composer"
            onSubmit={(event) => {
              event.preventDefault()
              void send()
            }}
          >
            <ScrollArea.Autosize mah="30dvh" type="auto" scrollbarSize={6} scrollbars="y">
              <InlineReferencePreview editor={editor} />
            </ScrollArea.Autosize>
            <div className="composer-tools" data-video={mode === 'video' || undefined}>
              {restored && (mode !== 'video' || isWanModel(videoModel)) && (
                <>
                  <input
                    type="file"
                    ref={filePicker}
                    hidden
                    multiple
                    accept={filePickerAccept[mode]}
                    onChange={(event) => {
                      const files = Array.from(event.target.files ?? [])
                      event.target.value = ''
                      void addLocalFiles(files)
                    }}
                  />
                  <ActionIcon
                    type="button"
                    variant="subtle"
                    color="gray"
                    radius={10}
                    className="composer-upload"
                    aria-label={uploadLabels[mode]}
                    title={uploadLabels[mode]}
                    disabled={busy || (mode !== 'agent' && references.length >= maxGenerationReferences)}
                    onMouseDown={event => event.preventDefault()}
                    onClick={() => filePicker.current?.click()}
                  >
                    <ComposerIcon name="plus" size={18} />
                  </ActionIcon>
                </>
              )}
              {restored && <CreationModeMenu mode={mode} savedMode={savedMode} disabled={busy} onChange={nextMode => void changeMode(nextMode)} />}
              {restored && (modelCatalog && model
                ? (
                    <Menu position="top-start" width="min(400px, calc(100vw - 24px))" radius={12} shadow="md" offset={8}>
                      <Menu.Target>
                        <Button
                          type="button"
                          variant="default"
                          size="compact-md"
                          className="mode model-trigger"
                          classNames={{ label: 'model-label' }}
                          disabled={busy}
                          aria-label={`${creationModes[mode]} 模型：${model.id}`}
                          title={model.name}
                          leftSection={<ComposerIcon name="model" size={18} />}
                          rightSection={<ComposerIcon name="chevron" size={12} />}
                        >
                          {model.name}
                        </Button>
                      </Menu.Target>
                      <Menu.Dropdown className="mode-dropdown" aria-label={`选择 ${creationModes[mode]} 模型`}>
                        <Text component="div" size="sm" fw={600} c="inherit" px="sm" pt={12} pb={8}>
                          选择
                          {creationModes[mode]}
                          模型
                        </Text>
                        <Menu.Label>{modelCatalog.provider}</Menu.Label>
                        <ScrollArea.Autosize mah="min(45dvh, 360px)" type="auto" scrollbarSize={6} scrollbars="y">
                          <Menu.RadioGroup value={model.id} onChange={selectModel}>
                            {modelCatalog.models.map(item => (
                              <Menu.RadioItem
                                key={item.id}
                                value={item.id}
                                closeMenuOnClick
                                styles={{
                                  itemIndicator: { display: 'none' },
                                  itemLabel: { minWidth: 0 },
                                }}
                                rightSection={item.id === model.id && <ComposerIcon name="check" size={16} />}
                              >
                                <Group gap={12} wrap="nowrap">
                                  <ThemeIcon size={36} radius={12} bg="rgb(255 255 255 / 8%)" c="inherit" style={{ flexShrink: 0 }}>
                                    <ComposerIcon name="model" size={18} />
                                  </ThemeIcon>
                                  <Text size="sm" truncate title={item.id} style={{ minWidth: 0 }}>{item.name}</Text>
                                </Group>
                              </Menu.RadioItem>
                            ))}
                          </Menu.RadioGroup>
                        </ScrollArea.Autosize>
                      </Menu.Dropdown>
                    </Menu>
                  )
                : <Text size="xs" c="dimmed">本地演示</Text>)}
              {mode === 'image' && imageModel && imageSettings && (
                <ImageParameters
                  capabilities={imageModel.capabilities}
                  settings={imageSettings}
                  disabled={busy}
                  onChange={setImageSettings}
                />
              )}
              {mode === 'video' && (
                <>
                  <VideoModeMenu
                    disabled={busy}
                    referenceMode={isWanModel(videoModel) && references.length > 0}
                    onTextMode={() => {
                      if (editor)
                        clearInlineReferences(editor)
                    }}
                  />
                  <VideoParameters model={videoModel} settings={videoSettings} disabled={busy} onChange={setVideoSettings} />
                </>
              )}
              <span className="composer-spacer" />
              <ActionIcon type="submit" size="md" radius="lg" aria-label="发送" title="发送（⌘/Ctrl + Enter）" disabled={!restored || !hasText || busy}>
                <ComposerIcon name="send" size={18} />
              </ActionIcon>
            </div>
          </form>
        </div>
        {artifactPreview && (
          <ArtifactDetail
            preview={artifactPreview}
            onSelect={index => setArtifactPreview({ ...artifactPreview, index })}
            onClose={() => closeArtifact()}
          />
        )}
      </div>
    </>
  )
}
