import type { AbstractAgent } from '@ag-ui/client'
import type { JSONContent } from '@tiptap/react'
import type { ConversationRun } from './conversation-run'
import type { CreationMode } from './creation-mode'
import type { ArtifactPreview } from './generation-presentation'
import type { StudioState } from './studio-state'
import type { ConversationHistory, GenerationDetails, StudioCatalogs } from '@/shared/api'
import type { ImageSettings, VideoMode, VideoModelId, VideoSettings } from '@/shared/model'
import { useCopilotKit } from '@copilotkit/react-core/v2'
import { useAgent } from '@copilotkit/react-core/v2/headless'
import Placeholder from '@tiptap/extension-placeholder'
import { useEditor } from '@tiptap/react'
import StarterKit from '@tiptap/starter-kit'
import { useEffect, useEffectEvent, useRef, useState } from 'react'
import { create } from 'zustand'
import { maxGenerationReferences, validVideoSource } from '@/shared/api'
import { normalizeImageSettings, normalizeVideoSettings, selectVideoMode, videoCapabilities, videoModeOptions } from '@/shared/model'
import { requestAutomaticTitle } from '../api/automatic-title'
import { HistoryError, historyRequest } from '../api/history'
import { requestMedia } from '../api/media'
import { agentPrompt, generationDocument, generationPrompt, InlineDocument, InlineReference, inlineReferences, inlineSourceVideo, InlineVideo, promptText, referenceNode, sourceVideoNode } from '../lib/inline-reference'
import { uploadReferences } from '../lib/upload-references'
import { useConversationHistory } from './use-conversation-history'
import { useThreadList } from './use-thread-list'

const useComposer = create<{ hasText: boolean, references: string[], sourceVideo?: string }>(() => ({ hasText: false, references: [] }))

function quoteRestriction(mode: CreationMode, model: VideoModelId, busy: boolean): string | undefined {
  if (busy)
    return '任务处理中'
  if (mode === 'agent')
    return '生成模式下可引用图片'
  if (mode === 'video' && !videoCapabilities(model).modes.includes('reference'))
    return '切换到支持参考图的视频模型后可引用图片'
}

function videoQuoteRestriction(mode: CreationMode, model: VideoModelId, busy: boolean, source?: string): string | undefined {
  if (mode !== 'video' || !videoCapabilities(model).videoSource)
    return '请选择支持视频输入的模型'
  if (busy)
    return '任务处理中'
  if (source)
    return '请先移除已添加的源视频'
}

function sessionIdFromUrl(): string | null {
  return new URLSearchParams(window.location.search).get('sessionId') || null
}

export function useStudioConversation(catalogs: StudioCatalogs): StudioState {
  const [selectedModels, setSelectedModels] = useState<Partial<Record<CreationMode, string>>>({})
  const { agent, isReady } = useAgent({ agentId: 'default' })
  const { copilotkit } = useCopilotKit()
  const [threadId, setThreadId] = useState<string>(() => sessionIdFromUrl() ?? window.history.state?.draftThreadId ?? crypto.randomUUID())
  const [isDraftThread, setIsDraftThread] = useState(() => !sessionIdFromUrl())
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
  const sourceVideo = useComposer(state => state.sourceVideo)
  const [preferredVideoModes, setPreferredVideoModes] = useState<Record<string, VideoMode | undefined>>({})
  const preferredVideoMode = preferredVideoModes[threadId]
  function setPreferredVideoMode(value?: VideoMode): void {
    setPreferredVideoModes(previous => ({ ...previous, [threadId]: value }))
  }
  const videoMode = selectVideoMode(videoModel, references.length, !!sourceVideo, preferredVideoMode)
  const [videoDraft, setVideoSettings] = useState<Partial<VideoSettings>>({})
  const videoSettings = normalizeVideoSettings(videoModel, videoDraft)
  const [artifactPreview, setArtifactPreview] = useState<ArtifactPreview>()
  const artifactTrigger = useRef<HTMLButtonElement>(null)
  const { historyMessages, generations, older, olderStatus, firstItemIndex, loadOlder, resetOlder, installHistory }
    = useConversationHistory(threadId, restored, activeThread)
  const resetOlderRequest = useEffectEvent(resetOlder)
  const installLatestHistory = useEffectEvent(installHistory)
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
      InlineReference.configure({
        sessionId: () => activeThread.current,
      }),
      InlineVideo.configure({
        sessionId: () => activeThread.current,
      }),
      InlineDocument,
      Placeholder.configure({ placeholder: '描述你的想法，开始创作' }),
    ],
    immediatelyRender: false,
    editorProps: {
      attributes: {
        'aria-label': '创作提示词',
        'role': 'textbox',
        'aria-multiline': 'true',
        'class': 'box-border min-h-[50px] ms-[5px] me-4 rounded-lg text-sm/6 caret-[#f1f1f2] outline-none [@media(max-width:540px)]:wrap-anywhere',
      },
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
    onCreate: () => useComposer.setState({ hasText: false, references: [], sourceVideo: undefined }),
    onUpdate: ({ editor }) => useComposer.setState({
      hasText: Boolean(promptText(editor)),
      references: inlineReferences(editor),
      sourceVideo: inlineSourceVideo(editor.getJSON()),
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
          installLatestHistory({
            messages,
            generations,
            before,
          }, threadId)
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

  const agentAcceptsImages = catalogs.agent?.models.find(item => item.id === modelId)?.acceptsImages
  const agentImageRestricted = mode === 'agent' && !agentAcceptsImages
    && (references.length > 0 || historyMessages.some(message => message.references?.length))
  const quoteUnavailable = quoteRestriction(mode, videoModel, busy || !restored)
  const visibleGeneration = showingHistory ? activeRun?.generation : undefined
  const showStartLayout = isDraftThread && !activeRun?.generation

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

  const videoQuoteUnavailable = videoQuoteRestriction(mode, videoModel, busy || !restored, sourceVideo)

  function addSourceVideo(source: string): void {
    if (!editor || videoQuoteUnavailable)
      return
    if (!validVideoSource(source)) {
      setError('请输入有效的 HTTP(S) 视频链接。')
      return
    }
    setError('')
    editor.chain().focus().setTextSelection(editor.state.selection.to).insertContent(sourceVideoNode(source)).run()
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
      await uploadReferences(editor, files, threadId, mode, controller, mode === 'video' && videoCapabilities(videoModel).videoSource === 'local-or-url')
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
    if (generationMode === 'video' && videoMode) {
      return {
        modelName,
        input: {
          mode: generationMode,
          ...content,
          model,
          settings: videoSettings,
          videoMode,
          ...(sourceVideo && { sourceVideo }),
        },
      }
    }
    if (generationMode === 'image' && imageSettings) {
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
    setPreferredVideoMode(input.mode === 'video'
      ? input.videoMode
      : undefined)
    editor?.commands.setContent(generationDocument(input))
    editor?.commands.focus('end')
  }

  async function retryGeneration(generation: GenerationDetails): Promise<void> {
    if (await changeMode(generation.input.mode) && activeThread.current === threadId)
      await sendMedia(generation, false)
  }

  function requestTitle(id: string, messageId: string): void {
    void requestAutomaticTitle(id, messageId).then((title) => {
      if (title !== undefined && !manualTitles.current.has(id)) {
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
    if (mode !== 'video' && inlineSourceVideo(editor.getJSON())) {
      setError('请移除源视频，或切换到视频生成。')
      return
    }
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
    if (draftThreads.current.delete(id) && id === activeThread.current) {
      setIsDraftThread(false)
      writeThreadUrl(id, 'replace')
    }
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
    setIsDraftThread(draftThreads.current.has(id))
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

  return {
    title: conversationTitle,
    showStartLayout,
    sidebar: {
      threads,
      pageStatus,
      nextCursor,
      onLoadMore: loadMore,
      current: threadId,
      title: conversationTitle,
      busy: navigationBusy,
      running: conversationRuns,
      onSelect: selectThread,
      onRename: renameThread,
      onDelete: deleteThread,
      onNew: newThread,
    },
    timeline: {
      threadId,
      historyMessages,
      activeRun,
      generations,
      pagination: {
        older,
        olderStatus,
        firstItemIndex,
        loadOlder,
      },
      showingHistory,
      showStartLayout,
      inert: !!artifactPreview,
      disabled: busy || !restored,
      error,
      quoteUnavailable,
      onPreview(preview: ArtifactPreview, trigger: HTMLButtonElement) {
        artifactTrigger.current = trigger
        setArtifactPreview(preview)
      },
      quoteImage,
      quoteVideo: addSourceVideo,
      videoQuoteUnavailable,
      editGeneration,
      retryGeneration,
    },
    composer: {
      editor,
      mode,
      savedMode,
      restored,
      busy,
      hasText,
      inert: !!artifactPreview,
      error: error || (!visibleGeneration
        ? activeRun?.error
        : undefined),
      referenceCount: references.length,
      modelCatalog,
      model,
      image: imageModel && imageSettings
        ? { capabilities: imageModel.capabilities, settings: imageSettings, onChange: setImageSettings }
        : undefined,
      video: {
        model: videoModel,
        settings: videoSettings,
        onChange: setVideoSettings,
        mode: videoMode,
        modes: videoModeOptions(videoModel, references.length, !!sourceVideo),
        selectMode: setPreferredVideoMode,
        sourceVideo,
      },
      changeMode,
      selectModel,
      addLocalFiles,
      send,
    },
    artifact: artifactPreview
      ? {
          preview: artifactPreview,
          onSelect: (index: number) => setArtifactPreview({ ...artifactPreview, index }),
          onClose: () => closeArtifact(),
        }
      : undefined,
  }
}
