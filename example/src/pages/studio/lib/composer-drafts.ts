import type { JSONContent } from '@tiptap/react'
import type { ImageSettings, VideoMode, VideoSettings } from '@/shared/model'
import { pendingAttachmentName } from './inline-reference'

export interface ComposerDraft {
  document?: JSONContent
  model?: string
  image?: Partial<ImageSettings>
  video?: Partial<VideoSettings>
  videoMode?: VideoMode
}

interface StoredDraft extends ComposerDraft {
  key: string
  updatedAt: number
}

const storeName = 'drafts'
const retention = 30 * 24 * 60 * 60 * 1000
let database: Promise<IDBDatabase> | undefined

function openDraftDatabase(): Promise<IDBDatabase> {
  database ??= new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open('pi-ai-adapters-studio', 3)
    request.onupgradeneeded = (event) => {
      const db = request.result
      const store = db.objectStoreNames.contains(storeName)
        ? request.transaction!.objectStore(storeName)
        : db.createObjectStore(storeName, { keyPath: 'key' })
      if (!store.indexNames.contains('updatedAt'))
        store.createIndex('updatedAt', 'updatedAt')
      if (event.oldVersion > 0 && event.oldVersion < 3)
        migrateDraftModels(store)
    }
    request.onsuccess = () => {
      const db = request.result
      db.onversionchange = () => {
        db.close()
        database = undefined
      }
      resolve(db)
    }
    request.onerror = () => reject(request.error)
  }).catch((error: unknown) => {
    database = undefined
    throw error
  })
  return database
}

function migrateDraftModels(store: IDBObjectStore): void {
  const oldPrefix = 'modelink-volcengine:'
  const request = store.openCursor()
  request.onsuccess = () => {
    const cursor = request.result
    if (!cursor)
      return
    const draft = cursor.value as StoredDraft
    if (typeof draft.model === 'string' && draft.model.startsWith(oldPrefix))
      cursor.update({ ...draft, model: `qiniu-volcengine:${draft.model.slice(oldPrefix.length)}` })
    cursor.continue()
  }
}

export function draftDocument(node: JSONContent): JSONContent {
  if (!node.content)
    return node
  return {
    ...node,
    content: node.content
      .filter(child => child.type !== pendingAttachmentName && !(child.type === 'text' && !child.text?.replaceAll('\u200B', '')))
      .map(draftDocument),
  }
}

export async function readComposerDraft(key: string): Promise<ComposerDraft | undefined> {
  const db = await openDraftDatabase()
  return new Promise((resolve, reject) => {
    const request = db.transaction(storeName).objectStore(storeName).get(key)
    request.onsuccess = () => {
      const draft = request.result as StoredDraft | undefined
      resolve(draft && Date.now() - draft.updatedAt < retention
        ? draft
        : undefined)
    }
    request.onerror = () => reject(request.error)
  })
}

async function updateDrafts(update: (store: IDBObjectStore) => void): Promise<void> {
  const db = await openDraftDatabase()
  return new Promise((resolve, reject) => {
    const transaction = db.transaction(storeName, 'readwrite')
    transaction.oncomplete = () => resolve()
    transaction.onabort = () => reject(transaction.error)
    try {
      update(transaction.objectStore(storeName))
    }
    catch (error) {
      transaction.abort()
      reject(error)
    }
  })
}

export function writeComposerDraft(key: string, draft: ComposerDraft): Promise<void> {
  return updateDrafts((store) => {
    const updatedAt = Date.now()
    store.put({ ...draft, key, updatedAt } satisfies StoredDraft)
    let retained = 0
    const request = store.index('updatedAt').openKeyCursor(null, 'prev')
    request.onsuccess = () => {
      const cursor = request.result
      if (!cursor)
        return
      if (++retained > 100 || updatedAt - Number(cursor.key) >= retention)
        store.delete(cursor.primaryKey)
      cursor.continue()
    }
  })
}

export function clearComposerDocument(key: string, submitted: JSONContent): Promise<void> {
  return updateDrafts((store) => {
    const request = store.get(key)
    request.onsuccess = () => {
      const draft = request.result as StoredDraft | undefined
      if (draft && JSON.stringify(draft.document) === JSON.stringify(draftDocument(submitted))) {
        store.put({
          ...draft,
          document: undefined,
          updatedAt: Date.now(),
        })
      }
    }
  })
}

export function deleteComposerDrafts(keys: string[]): Promise<void> {
  return updateDrafts((store) => {
    for (const key of keys)
      store.delete(key)
  })
}
