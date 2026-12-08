import { lstat } from 'node:fs/promises'
import path from 'node:path'
import { findOptimizedUpload, uploadRoot } from './optimizedUploads.js'

const mediaPaths = {
  images: /^\/uploads\/images\/([A-Za-z0-9._-]+\.(?:avif|gif|jpe?g|png|webp))$/i,
  audio: /^\/uploads\/audio\/([A-Za-z0-9._-]+\.(?:mp3|m4a|wav|ogg|flac|aac))$/i,
}

export function localUploadFilename(url, folder, origin) {
  if (typeof url !== 'string') return null
  let pathname = url.trim()
  if (/^https?:\/\//i.test(pathname)) {
    try {
      const parsed = new URL(pathname)
      if (parsed.origin !== origin || parsed.username || parsed.password) return null
      pathname = parsed.pathname
    } catch { return null }
  }
  try { return mediaPaths[folder].exec(decodeURIComponent(pathname.split(/[?#]/u, 1)[0]))?.[1] || null }
  catch { return null }
}

export async function readUploadFileSizes(urls, folder, {
  root = uploadRoot, origin = process.env.WEB_ORIGIN,
} = {}) {
  const filenames = new Map(urls.map((url) => [url, localUploadFilename(url, folder, origin)]))
  const names = [...new Set([...filenames.values()].filter(Boolean))]
  const sizes = new Map()
  for (let offset = 0; offset < names.length; offset += 16) {
    await Promise.all(names.slice(offset, offset + 16).map(async (name) => {
      const optimized = await findOptimizedUpload(root, folder, name).catch(() => null)
      if (optimized) {
        sizes.set(name, optimized.size)
        return
      }
      const info = await lstat(path.join(root, folder, name)).catch(() => null)
      if (info?.isFile()) sizes.set(name, info.size)
    }))
  }
  return new Map([...filenames].map(([url, name]) => [url, sizes.get(name) ?? null]))
}
