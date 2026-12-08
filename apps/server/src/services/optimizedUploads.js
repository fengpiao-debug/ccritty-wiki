import { lstat } from 'node:fs/promises'
import path from 'node:path'

export const uploadRoot = path.resolve(process.cwd(), 'uploads')
export const optimizedDirectory = '.optimized'

const optimizedExtensions = {
  images: { source: /^(?!\.)[A-Za-z0-9._-]+\.(?:avif|gif|jpe?g|png|webp)$/i, target: '.webp' },
  audio: { source: /^(?!\.)[A-Za-z0-9._-]+\.(?:flac|wav|m4a)$/i, target: '.mp3' },
}

export function optimizedUploadName(folder, filename) {
  const rule = Object.hasOwn(optimizedExtensions, folder) && optimizedExtensions[folder]
  return rule?.source.test(filename) ? `${filename}${rule.target}` : null
}

export async function findOptimizedUpload(root, folder, filename) {
  const name = optimizedUploadName(folder, filename)
  if (!name) return null
  const relativePath = path.join(folder, name)
  const info = await lstat(path.join(root, optimizedDirectory, relativePath)).catch((error) => {
    if (error.code !== 'ENOENT') throw error
  })
  return info?.isFile() && info.size > 0 ? { relativePath, size: info.size } : null
}

export function serveOptimizedUploads(root = uploadRoot) {
  return async (request, response, next) => {
    if (!['GET', 'HEAD'].includes(request.method)) return next()
    const match = /^\/(original\/)?(images|audio)\/([^/]+)$/.exec(request.path)
    if (!match) return next()
    const [, original, folder, encodedFilename] = match
    let filename
    try { filename = decodeURIComponent(encodedFilename) } catch { return next() }
    if (folder === 'images' && optimizedUploadName(folder, filename)) {
      response.set({ 'Content-Security-Policy': 'sandbox', 'X-Content-Type-Options': 'nosniff' })
    }
    const optimized = original ? null : await findOptimizedUpload(root, folder, filename)
    if (original && (folder !== 'images' || !optimizedUploadName(folder, filename))) return next()
    if (!original && !optimized) return next()
    const relativePath = original ? path.join(folder, filename) : optimized.relativePath
    const directory = original ? root : path.join(root, optimizedDirectory)
    response.sendFile(relativePath, { root: directory }, (error) => {
      if (error?.code === 'ENOENT' && !response.headersSent) return next()
      if (error?.status === 416 && !response.headersSent) return response.set(error.headers).status(416).end()
      if (error) next(error)
    })
  }
}
