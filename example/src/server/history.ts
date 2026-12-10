import type { GenerationDetails, ReferencePosition } from '../generation-record'
import { mkdirSync } from 'node:fs'
import { dirname } from 'node:path'
import process from 'node:process'
import { DatabaseSync } from 'node:sqlite'

export interface ChatMessage {
  id: string
  role: 'user' | 'assistant'
  content: string
  references?: string[]
  referencePositions?: ReferencePosition[]
  documents?: string[]
  documentAttachments?: DocumentAttachment[]
  documentPositions?: DocumentPosition[]
  image?: string
  video?: string
}

export interface DocumentAttachment {
  id: string
  name: string
}

export interface DocumentPosition {
  offset: number
  documentIndex: number
}

export interface StoredDocument extends DocumentAttachment {
  text: string
}

export interface ChatThread {
  id: string
  title: string
}

export type SessionMode = 'agent' | 'image' | 'video'

export function isGenerationMode(mode: unknown): mode is 'image' | 'video' {
  return mode === 'image' || mode === 'video'
}

// A session may have more than one request running in the same process.
const runningThreads = new Map<string, number>()

export function trackThreadRun(threadId: string): () => void {
  runningThreads.set(threadId, (runningThreads.get(threadId) ?? 0) + 1)
  return () => {
    const remaining = (runningThreads.get(threadId) ?? 1) - 1
    if (remaining)
      runningThreads.set(threadId, remaining)
    else
      runningThreads.delete(threadId)
  }
}

let database: DatabaseSync | undefined

export function chatDatabasePath(): string {
  return process.env.CHAT_DB_PATH || '.data/chat.sqlite'
}

function db(): DatabaseSync {
  if (database)
    return database
  const path = chatDatabasePath()
  mkdirSync(dirname(path), { recursive: true })
  database = new DatabaseSync(path)
  database.exec(`
    CREATE TABLE IF NOT EXISTS messages (
      id TEXT PRIMARY KEY,
      role TEXT NOT NULL CHECK (role IN ('user', 'assistant')),
      content TEXT NOT NULL
    )
  `)
  if (!database.prepare('SELECT 1 FROM pragma_table_info(\'messages\') WHERE name = \'attachments\'').get())
    database.exec('ALTER TABLE messages ADD COLUMN attachments TEXT')
  if (!database.prepare('SELECT 1 FROM pragma_table_info(\'messages\') WHERE name = \'thread_id\'').get())
    database.exec('ALTER TABLE messages ADD COLUMN thread_id TEXT NOT NULL DEFAULT \'default\'')
  if (!database.prepare('SELECT 1 FROM pragma_table_info(\'messages\') WHERE name = \'image\'').get())
    database.exec('ALTER TABLE messages ADD COLUMN image TEXT')
  if (!database.prepare('SELECT 1 FROM pragma_table_info(\'messages\') WHERE name = \'video\'').get())
    database.exec('ALTER TABLE messages ADD COLUMN video TEXT')
  database.exec('CREATE INDEX IF NOT EXISTS messages_by_thread ON messages (thread_id)')
  database.exec('CREATE INDEX IF NOT EXISTS messages_by_image ON messages (image) WHERE image IS NOT NULL')
  database.exec('CREATE INDEX IF NOT EXISTS messages_by_video ON messages (video) WHERE video IS NOT NULL')
  database.exec('CREATE TABLE IF NOT EXISTS thread_titles (thread_id TEXT PRIMARY KEY, title TEXT NOT NULL)')
  database.exec(`
    CREATE TABLE IF NOT EXISTS thread_modes (
      thread_id TEXT PRIMARY KEY,
      mode TEXT NOT NULL CHECK (mode IN ('agent', 'image', 'video'))
    )
  `)
  database.exec('CREATE TABLE IF NOT EXISTS generation_records (message_id TEXT PRIMARY KEY, details TEXT NOT NULL)')
  database.exec('CREATE TABLE IF NOT EXISTS uploaded_images (filename TEXT PRIMARY KEY, thread_id TEXT NOT NULL)')
  database.exec('CREATE TABLE IF NOT EXISTS deleted_threads (thread_id TEXT PRIMARY KEY)')
  database.exec(`
    CREATE TABLE IF NOT EXISTS uploaded_documents (
      id TEXT PRIMARY KEY,
      thread_id TEXT NOT NULL,
      name TEXT NOT NULL,
      text TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS uploaded_documents_by_thread ON uploaded_documents (thread_id);
  `)
  return database
}

export function isDeletedThread(threadId: string): boolean {
  return Boolean(db().prepare('SELECT 1 FROM deleted_threads WHERE thread_id = ?').get(threadId))
}

export function readSessionMode(threadId: string): SessionMode | null {
  const stored = db().prepare('SELECT mode FROM thread_modes WHERE thread_id = ?').get(threadId)?.mode
  if (stored === 'agent' || isGenerationMode(stored))
    return stored

  // Older generation exchanges were saved as adjacent prompt and media rows.
  // Keep mixed or incomplete histories available through the Agent composer.
  const history = readHistory(threadId)
  let mode: SessionMode | null = null
  for (let index = 0; index < history.length; index += 2) {
    const prompt = history[index]
    const result = history[index + 1]
    if (prompt.role !== 'user' || result?.role !== 'assistant' || (!result.video && !result.image))
      return 'agent'
    mode = result.video ? 'video' : 'image'
  }
  return mode
}

export function claimSessionMode(threadId: string, requested: SessionMode): boolean {
  const initial = readSessionMode(threadId) ?? requested
  db().prepare(`
    INSERT OR IGNORE INTO thread_modes (thread_id, mode) SELECT ?, ?
    WHERE NOT EXISTS (SELECT 1 FROM deleted_threads WHERE thread_id = ?)
  `).run(threadId, initial, threadId)
  return readSessionMode(threadId) === requested
}

export function switchSessionMode(threadId: string, mode: 'image' | 'video'): boolean {
  const previous = readSessionMode(threadId)
  if (!isGenerationMode(previous))
    return false

  const result = db().prepare(`
    INSERT INTO thread_modes (thread_id, mode) SELECT ?, ?
    WHERE NOT EXISTS (SELECT 1 FROM deleted_threads WHERE thread_id = ?)
    ON CONFLICT(thread_id) DO UPDATE SET mode = excluded.mode WHERE thread_modes.mode IN ('image', 'video')
  `).run(threadId, mode, threadId)
  return result.changes === 1
}

export function readHistory(threadId: string): ChatMessage[] {
  return db().prepare('SELECT id, role, content, image, video, attachments FROM messages WHERE thread_id = ? ORDER BY rowid').all(threadId).flatMap(({ id, role, content, image, video, attachments }) =>
    typeof id === 'string' && (role === 'user' || role === 'assistant') && typeof content === 'string'
      ? [
          {
            id,
            role,
            content,
            ...(typeof attachments === 'string' && JSON.parse(attachments)),
            ...(typeof image === 'string' && { image }),
            ...(typeof video === 'string' && { video }),
          },
        ]
      : [],
  )
}

export function saveMessage(threadId: string, message: ChatMessage): boolean {
  const attachments = message.references?.length || message.documents?.length
    ? JSON.stringify({
        references: message.references,
        referencePositions: message.referencePositions,
        documents: message.documents,
        documentAttachments: message.documentAttachments,
        documentPositions: message.documentPositions,
      })
    : null
  return db().prepare(`
    INSERT INTO messages (id, thread_id, role, content, image, video, attachments) SELECT ?, ?, ?, ?, ?, ?, ?
    WHERE NOT EXISTS (SELECT 1 FROM deleted_threads WHERE thread_id = ?)
    ON CONFLICT(id) DO UPDATE SET content = excluded.content, attachments = excluded.attachments
    WHERE messages.thread_id = excluded.thread_id
  `).run(message.id, threadId, message.role, message.content, message.image ?? null, message.video ?? null, attachments, threadId).changes === 1
}

export function saveUploadedDocument(threadId: string, { id, name, text }: StoredDocument): boolean {
  return db().prepare(`
    INSERT INTO uploaded_documents (id, thread_id, name, text) SELECT ?, ?, ?, ?
    WHERE NOT EXISTS (SELECT 1 FROM deleted_threads WHERE thread_id = ?)
  `).run(id, threadId, name, text, threadId).changes === 1
}

export function readDocument(threadId: string, id: string): StoredDocument | undefined {
  const row = db().prepare('SELECT name, text FROM uploaded_documents WHERE thread_id = ? AND id = ?').get(threadId, id)
  if (typeof row?.name === 'string' && typeof row.text === 'string')
    return { id, name: row.name, text: row.text }
}

export function readDocumentAttachment(threadId: string, id: string): DocumentAttachment | undefined {
  const name = db().prepare('SELECT name FROM uploaded_documents WHERE thread_id = ? AND id = ?').get(threadId, id)?.name
  if (typeof name === 'string')
    return { id, name }
}

export function hasImageArtifact(threadId: string, filename: string): boolean {
  return Boolean(db().prepare(`
    SELECT 1 FROM messages WHERE thread_id = ? AND role = 'assistant' AND image = ?
    UNION ALL
    SELECT 1 FROM uploaded_images WHERE thread_id = ? AND filename = ?
    LIMIT 1
  `).get(threadId, filename, threadId, filename))
}

export function saveUploadedImage(threadId: string, filename: string): void {
  const result = db().prepare(`
    INSERT INTO uploaded_images (thread_id, filename) SELECT ?, ?
    WHERE NOT EXISTS (SELECT 1 FROM deleted_threads WHERE thread_id = ?)
  `).run(threadId, filename, threadId)
  if (!result.changes)
    throw new Error('此对话已删除。')
}

export function readGenerations(threadId: string): Record<string, GenerationDetails> {
  const rows = db().prepare(`
    SELECT messages.id, generation_records.details
    FROM generation_records
    JOIN messages ON messages.id = generation_records.message_id
    WHERE messages.thread_id = ?
  `).all(threadId)
  return Object.fromEntries(rows.flatMap(({ id, details }) => typeof id === 'string' && typeof details === 'string'
    ? [
        [
          id,
          JSON.parse(details) as GenerationDetails,
        ],
      ]
    : []))
}

export function saveMediaExchange(threadId: string, user: ChatMessage & { generation?: GenerationDetails }, assistant: ChatMessage, ...additionalImages: ChatMessage[]): void {
  const connection = db()
  connection.exec('BEGIN')
  try {
    if (!saveMessage(threadId, user))
      throw new Error('无法保存此对话的生成结果。')
    if (user.generation) {
      connection.prepare('INSERT INTO generation_records (message_id, details) VALUES (?, ?)')
        .run(user.id, JSON.stringify(user.generation))
    }
    saveMessage(threadId, assistant)
    for (const image of additionalImages)
      saveMessage(threadId, image)
    connection.exec('COMMIT')
  }
  catch (error) {
    connection.exec('ROLLBACK')
    throw error
  }
}

export function readThreads(): ChatThread[] {
  const rows = db().prepare(`
    SELECT latest.thread_id AS id, thread_titles.title AS saved_title, (
      SELECT content FROM messages AS first
      WHERE first.thread_id = latest.thread_id AND first.role = 'user'
      ORDER BY first.rowid LIMIT 1
    ) AS title, MAX(latest.rowid) AS last_message
    FROM messages AS latest
    LEFT JOIN thread_titles ON thread_titles.thread_id = latest.thread_id
    GROUP BY latest.thread_id
    UNION ALL
    SELECT thread_id, title, NULL, NULL FROM thread_titles
    WHERE NOT EXISTS (SELECT 1 FROM messages WHERE messages.thread_id = thread_titles.thread_id)
    ORDER BY last_message DESC, id
  `).all()
  return rows.flatMap(({ id, saved_title, title }) => typeof id === 'string'
    ? [
        {
          id,
          title: typeof saved_title === 'string'
            ? saved_title
            : typeof title === 'string' && title.trim()
              ? title.replace(/\s+/g, ' ').trim().slice(0, 60)
              : '新对话',
        },
      ]
    : [])
}

export function readTitlePrompt(threadId: string, messageId: string): string | undefined {
  const first = db().prepare(`
    SELECT id, content FROM messages
    WHERE thread_id = ? AND role = 'user'
      AND thread_id NOT IN (SELECT thread_id FROM thread_titles)
    ORDER BY rowid LIMIT 1
  `).get(threadId)
  if (first?.id === messageId && typeof first.content === 'string')
    return first.content
}

export function saveAutomaticTitle(threadId: string, title: string): boolean {
  return db().prepare(`
    INSERT INTO thread_titles (thread_id, title) SELECT ?, ?
    WHERE EXISTS (SELECT 1 FROM messages WHERE thread_id = ?)
    ON CONFLICT(thread_id) DO NOTHING
  `).run(threadId, title, threadId).changes === 1
}

export function renameThread(threadId: string, title: string): boolean {
  return db().prepare(`
    INSERT INTO thread_titles (thread_id, title) SELECT ?, ?
    WHERE EXISTS (SELECT 1 FROM messages WHERE thread_id = ?)
       OR EXISTS (SELECT 1 FROM thread_modes WHERE thread_id = ?)
    ON CONFLICT(thread_id) DO UPDATE SET title = excluded.title
  `).run(threadId, title, threadId, threadId).changes === 1
}

export interface ThreadMediaFile {
  kind: 'image' | 'video'
  filename: string
}

export function deleteThread(threadId: string): 'missing' | 'busy' | ThreadMediaFile[] {
  if (runningThreads.has(threadId))
    return 'busy'

  const connection = db()
  connection.exec('BEGIN IMMEDIATE')
  try {
    if (isDeletedThread(threadId)) {
      connection.exec('COMMIT')
      return []
    }
    const exists = connection.prepare(`
      SELECT 1 FROM messages WHERE thread_id = ?
      UNION ALL SELECT 1 FROM thread_modes WHERE thread_id = ?
      UNION ALL SELECT 1 FROM thread_titles WHERE thread_id = ?
      UNION ALL SELECT 1 FROM uploaded_images WHERE thread_id = ?
      UNION ALL SELECT 1 FROM uploaded_documents WHERE thread_id = ?
      LIMIT 1
    `).get(threadId, threadId, threadId, threadId, threadId)
    if (!exists) {
      connection.exec('COMMIT')
      return 'missing'
    }
    const candidates = connection.prepare(`
      SELECT 'image' AS kind, image AS filename FROM messages WHERE thread_id = ? AND image IS NOT NULL
      UNION SELECT 'video', video FROM messages WHERE thread_id = ? AND video IS NOT NULL
      UNION SELECT 'image', filename FROM uploaded_images WHERE thread_id = ?
    `).all(threadId, threadId, threadId)

    connection.prepare('INSERT INTO deleted_threads (thread_id) VALUES (?)').run(threadId)
    connection.prepare('DELETE FROM generation_records WHERE message_id IN (SELECT id FROM messages WHERE thread_id = ?)').run(threadId)
    connection.prepare('DELETE FROM messages WHERE thread_id = ?').run(threadId)
    connection.prepare('DELETE FROM thread_modes WHERE thread_id = ?').run(threadId)
    connection.prepare('DELETE FROM thread_titles WHERE thread_id = ?').run(threadId)
    connection.prepare('DELETE FROM uploaded_images WHERE thread_id = ?').run(threadId)
    connection.prepare('DELETE FROM uploaded_documents WHERE thread_id = ?').run(threadId)

    const files: ThreadMediaFile[] = []
    for (const { kind, filename } of candidates) {
      if ((kind === 'image' || kind === 'video') && typeof filename === 'string' && !hasStoredMedia(kind, filename))
        files.push({ kind, filename })
    }
    connection.exec('COMMIT')
    return files
  }
  catch (error) {
    connection.exec('ROLLBACK')
    throw error
  }
}

export function hasStoredMedia(kind: 'image' | 'video', filename: string): boolean {
  if (kind === 'video')
    return Boolean(db().prepare('SELECT 1 FROM messages WHERE video = ? LIMIT 1').get(filename))
  return Boolean(db().prepare(`
    SELECT 1 FROM messages WHERE image = ?
    UNION ALL SELECT 1 FROM uploaded_images WHERE filename = ?
    LIMIT 1
  `).get(filename, filename))
}
