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
  try {
    const store = blobStore ? blobStore() : getStore({ name: EA_STORE_NAME, consistency: 'strong' })
    const entry = await store.getWithMetadata(EA_BLOB_KEY, { type: 'text' })
    if (entry?.data) {
      const m = entry.metadata || {}
      return { present: true, source: 'netlify_blobs', sha256: m.sha256 || null, size: m.size || null, version: m.version || '1.00' }
    }
  } catch { /* fall through to optional local module */ }

  try {
    const local = await import('./copier-ea.mjs')
    if (local?.EA_BASE64) {
      return { present: true, source: 'local_bundle', sha256: local.EA_SHA256, size: local.EA_SIZE, version: local.EA_VERSION }
    }
  } catch { /* not bundled (expected on public repo CI) */ }

  return { present: false, source: null, sha256: null, size: null, version: null }
}

export async function loadEaBinary({ blobStore } = {}) {
  try {
    const store = blobStore ? blobStore() : getStore({ name: EA_STORE_NAME, consistency: 'strong' })
    const entry = await store.getWithMetadata(EA_BLOB_KEY, { type: 'text' })
    if (entry?.data) {
      const buf = Buffer.from(entry.data, 'base64')
      const m = entry.metadata || {}
      return {
        buffer: buf,
        filename: m.filename || EA_BLOB_KEY,
        sha256: m.sha256 || sha256Buf(buf),
        version: m.version || '1.00',
        source: 'netlify_blobs',
      }
    }
  } catch { /* fall through */ }

  try {
    const local = await import('./copier-ea.mjs')
    if (local?.EA_BASE64) {
      return {
        buffer: Buffer.from(local.EA_BASE64, 'base64'),
        filename: local.EA_FILENAME || EA_BLOB_KEY,
        sha256: local.EA_SHA256,
        version: local.EA_VERSION || '1.00',
        source: 'local_bundle',
      }
    }
  } catch { /* absent */ }

  return null
}
