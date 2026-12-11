import type { Editor, JSONContent } from '@tiptap/react'
import { Plugin, PluginKey } from '@tiptap/pm/state'
import { Decoration, DecorationSet } from '@tiptap/pm/view'
import { maxGenerationReferences, maxReferenceFileBytes } from '../../../shared/api'
import { documentReferenceNode, inlineDocuments, inlineReferences, referenceNode } from './inline-reference'

export const documentFileAccept = '.pdf,.doc,.docx,.xls,.xlsx,.ppt,.pptx,.txt,.md,.markdown,.rtf'
const documentExtensions = new Set(documentFileAccept.split(','))

interface AttachmentUpload {
  file: File
  document: boolean
}

async function uploadAttachment({ file, document }: AttachmentUpload, sessionQuery: string, signal: AbortSignal): Promise<JSONContent> {
  const form = new FormData()
  form.append('file', file)
  const response = await fetch(`/api/uploads?${sessionQuery}${document ? '&kind=document' : ''}`, {
    method: 'POST',
    body: form,
    signal,
  })
  const result = await response.json()
  if (!response.ok)
    throw new Error(result.error || '附件上传失败。')
  return document
    ? documentReferenceNode({ id: result.id, name: result.name })
    : referenceNode(result.file)
}

function validateAttachmentCounts(editor: Editor, images: number, documents: number): void {
  if (images > 0 && inlineReferences(editor).length + images > maxGenerationReferences)
    throw new Error(`最多引用 ${maxGenerationReferences} 张图片。`)
  if (documents > 0 && inlineDocuments(editor.getJSON()).length + documents > 8)
    throw new Error('每条消息最多附 8 份文档。')
}

export async function uploadReferences(editor: Editor, files: File[], threadId: string, mode: 'agent' | 'image' | 'video', controller: AbortController): Promise<void> {
  const uploads = files.map(file => ({ file, document: mode === 'agent' && documentExtensions.has(file.name.slice(file.name.lastIndexOf('.')).toLowerCase()) }))
  const images = uploads.filter(upload => !upload.document)
  validateAttachmentCounts(editor, images.length, uploads.length - images.length)
  if (images.some(({ file }) => file.size > maxReferenceFileBytes))
    throw new Error('单张参考图片不能超过 20 MB。')

  const key = new PluginKey<DecorationSet>('referenceUpload')
  const marker = document.createElement('button')
  marker.type = 'button'
  marker.className = 'inline-image-reference attachment-chip mx-0.5 mb-1 gap-[5px] bg-[#202123] pr-[5px] pl-[3px] align-middle'
  marker.textContent = '上传中 ×'
  marker.title = '取消上传'
  marker.setAttribute('aria-label', '取消上传附件')
  marker.onclick = () => controller.abort()
  const placeholder = (position: number): Decoration => Decoration.widget(position, marker, { side: -1 })
  // Map the insertion point through edits without putting transient uploads into undo history or drafts.
  editor.registerPlugin(new Plugin({
    key,
    state: {
      init: (_, state) => DecorationSet.create(state.doc, [
        placeholder(state.selection.to),
      ]),
      apply(tr, decorations) {
        const next: number | undefined = tr.getMeta(key)
        return next === undefined
          ? decorations.map(tr.mapping, tr.doc)
          : DecorationSet.create(tr.doc, [
              placeholder(next),
            ])
      },
    },
    props: {
      decorations: state => key.getState(state),
    },
  }))
  try {
    const query = `sessionId=${encodeURIComponent(threadId)}&mode=${mode}`
    for (const upload of uploads) {
      marker.textContent = upload.document ? '正在解析文档… ×' : '上传中 ×'
      const content = await uploadAttachment(upload, query, controller.signal)
      if (controller.signal.aborted || editor.isDestroyed)
        return
      const anchor = key.getState(editor.state)?.find()[0]
      if (!anchor)
        return
      validateAttachmentCounts(editor, Number(!upload.document), Number(upload.document))
      const node = editor.schema.nodeFromJSON(content)
      const tr = editor.state.tr.insert(anchor.from, node)
      editor.view.dispatch(tr.setMeta(key, anchor.from + node.nodeSize))
    }
  }
  finally {
    if (!editor.isDestroyed)
      editor.unregisterPlugin(key)
  }
}
