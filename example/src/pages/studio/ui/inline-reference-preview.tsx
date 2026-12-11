import type { Editor } from '@tiptap/react'
import type { JSX } from 'react'
import { Tooltip } from '@mantine/core'
import { useTimeout } from '@mantine/hooks'
import { EditorContent } from '@tiptap/react'
import { useEffect, useState } from 'react'

function referenceTarget(target: EventTarget | null): HTMLElement | null {
  return target instanceof Element
    ? target.closest<HTMLElement>('.inline-image-reference')
    : null
}

export function InlineReferencePreview({ editor }: { editor: Editor | null }): JSX.Element {
  const [target, setTarget] = useState<HTMLElement | null>(null)
  const { start, clear } = useTimeout((element: HTMLElement) => {
    if (element.isConnected)
      setTarget(element)
  }, 180)
  const file = target?.dataset.referenceFile

  useEffect(() => {
    if (target)
      target.dataset.previewOpen = 'true'
    function closePreview(): void {
      clear()
      setTarget(null)
    }
    function closeOnOutsidePointer(event: PointerEvent): void {
      if (referenceTarget(event.target) !== target)
        closePreview()
    }
    function closeOnEscape(event: KeyboardEvent): void {
      if (event.key === 'Escape')
        closePreview()
    }
    document.addEventListener('pointerdown', closeOnOutsidePointer)
    document.addEventListener('keydown', closeOnEscape)
    editor?.on('update', closePreview)
    return () => {
      if (target)
        delete target.dataset.previewOpen
      document.removeEventListener('pointerdown', closeOnOutsidePointer)
      document.removeEventListener('keydown', closeOnEscape)
      editor?.off('update', closePreview)
    }
  }, [clear, editor, target])

  return (
    <div
      onPointerOver={(event) => {
        const next = referenceTarget(event.target)
        if (event.pointerType === 'mouse' && next && next !== referenceTarget(event.relatedTarget))
          start(next)
      }}
      onPointerOut={(event) => {
        if (event.pointerType === 'mouse' && referenceTarget(event.target) !== referenceTarget(event.relatedTarget)) {
          clear()
          setTarget(null)
        }
      }}
      onPointerUp={(event) => {
        if (event.pointerType === 'touch') {
          clear()
          setTarget(referenceTarget(event.target))
        }
      }}
    >
      <EditorContent editor={editor} />
      {target && file && (
        <Tooltip
          target={target}
          opened
          withinPortal
          offset={6}
          classNames={{ tooltip: 'inline-reference-preview pointer-events-none box-border w-max rounded-xl! border border-solid border-[#414347] bg-[#222326]! p-1.5! shadow-[0_8px_24px_#0007]' }}
          label={<img className="block max-h-[min(280px,50dvh)] max-w-[min(280px,85vw)] rounded-lg object-contain" src={`/api/images?file=${encodeURIComponent(file)}&variant=preview`} alt={target.getAttribute('aria-label') ?? '参考图预览'} decoding="async" />}
        />
      )}
    </div>
  )
}
