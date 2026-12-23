import { createHash } from 'node:crypto'
import { getStore } from '@netlify/blobs'

export const EA_STORE_NAME = 'arena-private-assets'
export const EA_BLOB_KEY = 'AIArenaCopier.ex5'
export const MAX_EA_BYTES = 512 * 1024 // 512 KB cap

export function sha256Buf(buf) {
  return createHash('sha256').update(buf).digest('hex')
}

export async function saveEaBinary(bytes, { version = '1.00', blobStore } = {}) {
  const buf = Buffer.isBuffer(bytes) ? bytes : Buffer.from(bytes)
  if (buf.byteLength < 1024 || buf.byteLength > MAX_EA_BYTES) {
    throw new Error('invalid_ea_size')
  }
  const sha256 = sha256Buf(buf)
  const store = blobStore ? blobStore() : getStore({ name: EA_STORE_NAME, consistency: 'strong' })
  await store.set(EA_BLOB_KEY, buf.toString('base64'), {
    metadata: { filename: EA_BLOB_KEY, version, sha256, size: buf.byteLength, uploaded_utc: new Date().toISOString() },
  })
  return { filename: EA_BLOB_KEY, version, sha256, size: buf.byteLength }
}

export async function getEaBinaryInfo({ blobStore } = {}) {
  const ea = await loadEaBinary({ blobStore })
  if (!ea) return { present: false, source: null, sha256: null, size: null, version: null }
  return { present: true, source: ea.source, sha256: ea.sha256, size: ea.buffer.length, version: ea.version }
}

export async function loadEaBinary({ blobStore } = {}) {
  try {
    const store = blobStore ? blobStore() : getStore({ name: EA_STORE_NAME, consistency: 'strong' })
    const entry = await store.getWithMetadata(EA_BLOB_KEY, { type: 'text' })
    if (entry?.data) {
      const buf = Buffer.from(entry.data, 'base64')
      const m = entry.metadata || {}
      const sha256 = sha256Buf(buf)
      if (buf.length < 1024 || buf.length > MAX_EA_BYTES || sha256 !== m.sha256) return null
      return {
        buffer: buf,
        filename: EA_BLOB_KEY,
        sha256,
        version: m.version || '1.00',
        source: 'netlify_blobs',
      }
    }
  } catch { /* fall through */ }

  try {
    const local = await import('./copier-ea.mjs')
    if (local?.EA_BASE64) {
      const buffer = Buffer.from(local.EA_BASE64, 'base64')
      if (buffer.length < 1024 || buffer.length > MAX_EA_BYTES || sha256Buf(buffer) !== local.EA_SHA256) return null
      return {
        buffer,
        filename: EA_BLOB_KEY,
        sha256: local.EA_SHA256,
        version: local.EA_VERSION || '1.00',
        source: 'local_bundle',
      }
    }
  } catch { /* absent */ }

  return null
}
