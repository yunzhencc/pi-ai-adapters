import type { Buffer } from 'node:buffer'
import { randomBytes, randomUUID } from 'node:crypto'
import { closeSync, linkSync, openSync, readFileSync, unlinkSync, writeFileSync } from 'node:fs'

export function readOrCreateConfigKey(path: string): Buffer {
  try {
    return readFileSync(path)
  }
  catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT')
      throw error
  }
  const temporary = `${path}.${randomUUID()}`
  const handle = openSync(temporary, 'wx', 0o600)
  try {
    try {
      writeFileSync(handle, randomBytes(32))
    }
    finally {
      closeSync(handle)
    }
    try {
      linkSync(temporary, path)
    }
    catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'EEXIST')
        throw error
    }
    return readFileSync(path)
  }
  finally {
    unlinkSync(temporary)
  }
}
