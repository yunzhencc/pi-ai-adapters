import type { HTMLAttributes, JSX } from 'react'
import type { ChatThread } from '../server/history'
import { ActionIcon, Button, Drawer, Menu, Modal, ScrollArea, Text } from '@mantine/core'
import { useDisclosure, useWindowEvent } from '@mantine/hooks'
import { useCallback, useRef, useState } from 'react'

interface SidebarProps {
  resizeHandle: HTMLAttributes<HTMLDivElement> & { 'data-dragging'?: boolean }
  threads: ChatThread[]
  pageStatus: 'idle' | 'loading' | 'error' | 'done'
  nextCursor: string | null | undefined
  onLoadMore: () => void
  current: string
  title: string
  busy: boolean
  running: ReadonlyMap<string, { mode: 'agent' | 'image' | 'video', pending: boolean }>
  onSelect: (id: string) => void
  onRename: (id: string, title: string) => Promise<void>
  onDelete: (id: string) => Promise<void>
  onNew: () => void
}

const runningLabels = {
  agent: '回复中',
  image: '生图中',
  video: '生视频中',
}

const titleSegmenter = new Intl.Segmenter()

export function ConversationTitle({ title }: { title: string }): JSX.Element {
  const characters = Array.from(titleSegmenter.segment(title), part => part.segment)
  const label = characters.length > 20
    ? `${characters.slice(0, 19).join('')}…`
    : title
  return <h1 className="conversation-title" title={title} aria-label={title}>{label}</h1>
}

export function ConversationSidebar({ resizeHandle, threads, pageStatus, nextCursor, onLoadMore, current, title, busy, running, onSelect, onRename, onDelete, onNew }: SidebarProps): JSX.Element {
  const [opened, { open, close }] = useDisclosure(false)
  const [menuId, setMenuId] = useState<string | null>(null)
  const [editing, setEditing] = useState<ChatThread | null>(null)
  const [deleteTarget, setDeleteTarget] = useState<ChatThread | null>(null)
  const [saving, setSaving] = useState(false)
  const [deleting, setDeleting] = useState(false)
  const [error, setError] = useState('')
  const listViewport = useRef<HTMLDivElement>(null)
  const editActive = useRef(false)
  const trigger = useRef<HTMLButtonElement | null>(null)

  const watchListEnd = useCallback((element: HTMLDivElement | null) => {
    if (!element)
      return
    const observer = new IntersectionObserver(([entry]) => {
      if (entry?.isIntersecting)
        onLoadMore()
    }, { root: listViewport.current })
    observer.observe(element)
    return () => observer.disconnect()
  }, [onLoadMore])

  useWindowEvent('resize', () => {
    if (opened && window.innerWidth > 540) {
      setMenuId(null)
      close()
    }
  })

  function select(id: string): void {
    onSelect(id)
    close()
  }

  function finishRename(value: string, returnFocus: boolean): void {
    if (!editing || !editActive.current)
      return
    editActive.current = false
    setEditing(null)
    if (returnFocus)
      trigger.current?.focus()
    const title = value.trim()
    if (!title || title === editing.title)
      return
    setSaving(true)
    void onRename(editing.id, title)
      .catch((cause: unknown) => setError(cause instanceof Error
        ? cause.message
        : '重命名失败，请重试。'))
      .finally(() => setSaving(false))
  }

  async function confirmDelete(): Promise<void> {
    if (!deleteTarget || deleting || busy || running.get(deleteTarget.id)?.pending)
      return
    setDeleting(true)
    setError('')
    try {
      await onDelete(deleteTarget.id)
      setDeleteTarget(null)
    }
    catch (cause) {
      setError(cause instanceof Error
        ? cause.message
        : '删除失败，请重试。')
    }
    finally {
      setDeleting(false)
    }
  }

  function cancelDelete(): void {
    if (!deleting) {
      setDeleteTarget(null)
      setError('')
      trigger.current?.focus()
    }
  }

  const brand = (
    <span className="sidebar-brand">
      <img src="/pi-logo.svg" alt="" width={16} height={16} />
      Pi Agent
    </span>
  )
  const menu = (
    <>
      <Button
        fullWidth
        variant="default"
        justify="flex-start"
        className="new-chat"
        disabled={busy}
        leftSection={(
          <svg aria-hidden="true" width={16} height={16} viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeLinecap="round">
            <path d="M8 2.5v11m-5.5-5.5h11" />
          </svg>
        )}
        onClick={() => {
          onNew()
          close()
        }}
      >
        新对话
      </Button>
      <Text size="xs" className="thread-label">最近对话</Text>
      <ScrollArea
        className="thread-scroll"
        type="auto"
        scrollbarSize={6}
        scrollbars="y"
        classNames={{ content: 'thread-scroll-content' }}
        viewportRef={listViewport}
        onScrollPositionChange={({ y }) => {
          const viewport = listViewport.current
          if (pageStatus === 'idle' && viewport && y + viewport.clientHeight >= viewport.scrollHeight - 1)
            onLoadMore()
        }}
      >
        <nav aria-label="最近对话">
          {threads.map((thread) => {
            const run = running.get(thread.id)
            return (
              <div
                key={thread.id}
                className="thread-row"
                data-active={thread.id === current || undefined}
                data-menu-open={menuId === thread.id || undefined}
              >
                <span className="thread-icon" aria-hidden="true">
                  <svg width={16} height={16} viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth={1.2} strokeLinecap="round" strokeLinejoin="round">
                    <path d="M14 7.6a6 6 0 0 1-8.8 5.3L2.4 14l.8-2.8A6 6 0 1 1 14 7.6Z" />
                    <path d="M5.3 7.8h.1m2.5 0h.1m2.5 0h.1" strokeWidth={1.5} />
                  </svg>
                </span>
                {editing?.id === thread.id
                  ? (
                      <input
                        autoFocus
                        aria-label="对话名称"
                        className="thread-rename-input"
                        defaultValue={editing.title}
                        onFocus={event => event.currentTarget.select()}
                        onChange={(event) => {
                          if (!(event.nativeEvent as InputEvent).isComposing)
                            event.currentTarget.value = Array.from(event.currentTarget.value).slice(0, 20).join('')
                        }}
                        onCompositionEnd={(event) => {
                          event.currentTarget.value = Array.from(event.currentTarget.value).slice(0, 20).join('')
                        }}
                        onBlur={event => finishRename(event.currentTarget.value, false)}
                        onKeyDown={(event) => {
                          event.stopPropagation()
                          if (event.nativeEvent.isComposing || event.keyCode === 229)
                            return
                          if (event.key === 'Enter' || event.key === 'Escape') {
                            event.preventDefault()
                            finishRename(event.key === 'Escape'
                              ? ''
                              : event.currentTarget.value, true)
                          }
                        }}
                      />
                    )
                  : (
                      <button
                        type="button"
                        className="thread-link"
                        aria-current={thread.id === current
                          ? 'page'
                          : undefined}
                        disabled={busy}
                        onClick={() => select(thread.id)}
                        title={thread.title}
                      >
                        <span className="thread-title">{thread.title}</span>
                      </button>
                    )}
                {run?.pending && <span className="thread-running" role="status">{runningLabels[run.mode]}</span>}
                <span className="thread-more-slot">
                  <Menu
                    opened={menuId === thread.id}
                    onChange={open => setMenuId(previous => open
                      ? thread.id
                      : previous === thread.id
                        ? null
                        : previous)}
                    position="bottom-start"
                    offset={4}
                    width={160}
                    radius={12}
                    zIndex={310}
                    withinPortal
                    returnFocus={!editing && !deleteTarget}
                    classNames={{ dropdown: 'thread-dropdown', item: 'thread-menu-item' }}
                  >
                    <Menu.Target>
                      <ActionIcon
                        className="thread-more"
                        size={16}
                        variant="subtle"
                        color="gray"
                        aria-label={`更多操作：${thread.title}`}
                        disabled={busy}
                        onFocus={event => trigger.current = event.currentTarget}
                        onClick={event => trigger.current = event.currentTarget}
                      >
                        <svg aria-hidden="true" width={16} height={16} viewBox="0 0 16 16" fill="currentColor">
                          <circle cx="3" cy="8" r="1.2" />
                          <circle cx="8" cy="8" r="1.2" />
                          <circle cx="13" cy="8" r="1.2" />
                        </svg>
                      </ActionIcon>
                    </Menu.Target>
                    <Menu.Dropdown>
                      <Menu.Item onClick={() => select(thread.id)}>打开</Menu.Item>
                      <Menu.Item
                        disabled={saving}
                        onClick={() => {
                          setError('')
                          editActive.current = true
                          setEditing(thread)
                        }}
                      >
                        重命名
                      </Menu.Item>
                      <Menu.Item
                        disabled={run?.pending || saving}
                        title={run?.pending ? '任务完成后可删除此对话' : undefined}
                        onClick={() => {
                          setError('')
                          setDeleteTarget(thread)
                        }}
                      >
                        删除
                      </Menu.Item>
                    </Menu.Dropdown>
                  </Menu>
                </span>
              </div>
            )
          })}
        </nav>
        {pageStatus === 'idle' && <div key={nextCursor} ref={watchListEnd} className="thread-page-end" aria-hidden="true" />}
        {pageStatus === 'loading' && <Text size="xs" className="thread-page-status" role="status">正在加载对话…</Text>}
        {pageStatus === 'error' && <Button size="compact-xs" variant="subtle" onClick={onLoadMore}>加载失败，重试</Button>}
      </ScrollArea>
      {error && !deleteTarget && <p className="thread-error" role="alert">{error}</p>}
    </>
  )
  return (
    <>
      <aside id="conversation-sidebar" className="conversation-sidebar" aria-label="会话栏">
        <div
          {...resizeHandle}
          aria-label="调整侧栏宽度"
          aria-controls="conversation-sidebar"
          className="conversation-sidebar-resize"
        />
        {resizeHandle['data-dragging'] && <div aria-hidden="true" className="conversation-sidebar-resize-overlay" />}
        <div className="sidebar-header">{brand}</div>
        {!opened && menu}
      </aside>
      <div className="mobile-conversation-bar">
        <ActionIcon size={32} aria-label="打开会话栏" variant="default" onClick={open}>
          <svg aria-hidden="true" width={18} height={18} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.65" strokeLinecap="round" strokeLinejoin="round">
            <rect x="3" y="3" width="18" height="18" rx="2" />
            <path d="M9 3v18" />
          </svg>
        </ActionIcon>
        <ConversationTitle title={title} />
      </div>
      {opened && (
        <Drawer
          opened={opened}
          onClose={() => {
            setMenuId(null)
            close()
          }}
          closeOnEscape={!menuId && !editing && !deleteTarget}
          title={brand}
          size="min(240px, calc(100vw - 48px))"
          classNames={{ header: 'sidebar-header', content: 'sidebar-drawer-content', body: 'sidebar-drawer' }}
        >
          {menu}
        </Drawer>
      )}
      <Modal
        opened={!!deleteTarget}
        onClose={cancelDelete}
        title="删除对话"
        size={380}
        centered
        withCloseButton={false}
        closeOnEscape={!deleting}
        closeOnClickOutside={!deleting}
        zIndex={320}
        radius="md"
        classNames={{ content: 'thread-delete-dialog', header: 'thread-delete-header' }}
      >
        <p className="thread-delete-description">
          确定删除“
          {deleteTarget?.title}
          ”？删除后无法恢复。
        </p>
        {error && deleteTarget && <p className="thread-error" role="alert">{error}</p>}
        <div className="thread-delete-actions">
          <Button variant="subtle" color="gray" disabled={deleting} onClick={cancelDelete}>取消</Button>
          <Button
            color="red"
            disabled={deleting || busy || (deleteTarget
              ? running.get(deleteTarget.id)?.pending
              : false)}
            onClick={() => void confirmDelete()}
          >
            删除
          </Button>
        </div>
      </Modal>
    </>
  )
}
