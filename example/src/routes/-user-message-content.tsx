import type { JSX, ReactNode } from 'react'
import type { ChatMessage } from '../server/history'
import { Fragment } from 'react'
import { validReferencePositions } from '../generation-record'

export function UserMessageContent({ message }: {
  message: Pick<ChatMessage, 'documentAttachments' | 'documentPositions' | 'references' | 'referencePositions'> & { content?: unknown }
}): JSX.Element {
  const text = typeof message.content === 'string'
    ? message.content
    : ''
  const documents = message.documentAttachments ?? []
  // Older messages only stored the attachment list, so display it at the start of the bubble.
  const documentPositions = message.documentPositions ?? documents.map((_document, documentIndex) => ({ offset: 0, documentIndex }))
  const tags: { offset: number, length: number, content: ReactNode }[] = []
  for (const { offset, documentIndex } of documentPositions) {
    const document = documents[documentIndex]
    if (!document)
      continue
    tags.push({
      offset,
      length: 0,
      content: (
        <span className="inline-document-reference" title={document.name}>
          <span className="document-reference-icon" aria-hidden="true" />
          <span className="document-reference-name">{document.name}</span>
        </span>
      ),
    })
  }
  const references = message.references ?? []
  if (validReferencePositions(text, references, message.referencePositions)) {
    for (const { offset, referenceIndex } of message.referencePositions) {
      const file = references[referenceIndex]
      const label = `图片${referenceIndex + 1}`
      tags.push({
        offset,
        length: label.length,
        content: (
          <span className="inline-image-reference">
            <img src={`/api/images?file=${encodeURIComponent(file!)}&variant=chip`} alt="" decoding="async" />
            <span>{label}</span>
          </span>
        ),
      })
    }
  }
  tags.sort((a, b) => a.offset - b.offset || a.length - b.length)
  let cursor = 0
  return (
    <div className="bubble">
      {tags.map(({ offset, length, content }, index) => {
        const before = offset >= cursor
          ? text.slice(cursor, offset)
          : ''
        cursor = Math.max(cursor, offset + length)
        return (
          <Fragment key={index}>
            {before}
            {content}
          </Fragment>
        )
      })}
      {text.slice(cursor)}
    </div>
  )
}
