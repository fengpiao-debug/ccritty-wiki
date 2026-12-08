import { execFile } from 'node:child_process'
import { createHash, randomUUID } from 'node:crypto'
import { createReadStream } from 'node:fs'
import { constants, copyFile, link, lstat, mkdir, readFile, readdir, realpath, unlink, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { parseArgs, promisify } from 'node:util'
import { parseFile } from 'music-metadata'
import sharp from 'sharp'
import { prepareImagePreview } from '../src/services/imagePreview.js'
import { findOptimizedUpload, optimizedDirectory, optimizedUploadName, uploadRoot } from '../src/services/optimizedUploads.js'
import { localUploadFilename } from '../src/services/uploadFileSizes.js'

const MB = 1024 * 1024
const bitrate = 192_000
const folders = ['images', 'audio']
const imageSettings = ['faviconUrl', 'headerLogoUrl', 'footerLogoUrl', 'aboutQrCodeUrl']
const run = promisify(execFile)

function temporaryPath(directory, extension) {
  return path.join(directory, `.pending-${randomUUID()}${extension}`)
}

async function ensureDirectory(directory) {
  await mkdir(directory).catch((error) => { if (error.code !== 'EEXIST') throw error })
  if (!(await lstat(directory)).isDirectory()) throw new Error(`Expected a directory: ${directory}`)
}

async function encodeImage(source, target) {
  const preview = await prepareImagePreview(await readFile(source))
  if (!preview) return false
  await writeFile(target, preview, { flag: 'wx' })
  return true
}

async function encodeAudio(source, target, bytes, ffmpeg) {
  const { format } = await parseFile(source, { duration: true, skipCovers: true })
  if (format.lossless !== true || format.duration * bitrate / 8 > bytes * 0.9) return false
  if (!(format.duration > 0)) throw new Error('Could not determine the duration of the original audio')
  await run(ffmpeg, [
    '-nostdin', '-hide_banner', '-loglevel', 'error', '-xerror', '-n', '-threads', '1', '-i', source,
    '-map', '0:a:0', '-map_metadata', '0', '-ac', '2', '-threads', '1', '-codec:a', 'libmp3lame',
    '-b:a', '192k', '-id3v2_version', '3', target,
  ], { timeout: 10 * 60_000, windowsHide: true })
  const output = await parseFile(target, { duration: true, skipCovers: true })
  if (!(output.format.duration > 0) || Math.abs(output.format.duration - format.duration) > 0.5) {
    throw new Error('The MP3 duration does not match the original audio')
  }
  return true
}

async function fingerprint(filename) {
  const hash = createHash('sha256')
  for await (const chunk of createReadStream(filename)) hash.update(chunk)
  return hash.digest('hex')
}

async function removeTemporaryFile(filename) {
  await unlink(filename).catch((error) => { if (error.code !== 'ENOENT') throw error })
}

function assertUnchanged(current, original) {
  if (!current.isFile() || current.size !== original.size || current.mtimeMs !== original.mtimeMs || current.ino !== original.ino) {
    throw new Error('Source file changed during processing')
  }
}

async function archiveOriginal({ source, info, folder, filename, size, archive, siteUrl }) {
  const response = await fetch(new URL(`/uploads/${folder}/${filename}`, siteUrl), {
    method: 'HEAD', redirect: 'error', signal: AbortSignal.timeout(10_000),
  })
  if (!response.ok || response.headers.get('content-type') !== 'audio/mpeg' || Number(response.headers.get('content-length')) !== size) {
    throw new Error('Local API is not serving the compressed file; the original was kept')
  }

  const directory = path.join(archive, folder)
  const destination = path.join(directory, filename)
  const pending = temporaryPath(directory, '.copy')
  await ensureDirectory(directory)
  const originalHash = await fingerprint(source)
  try {
    await copyFile(source, pending, constants.COPYFILE_EXCL)
    if (originalHash !== await fingerprint(pending)) throw new Error('Archive checksum mismatch')
    await link(pending, destination).catch((error) => { if (error.code !== 'EEXIST') throw error })
    if (!(await lstat(destination)).isFile() || originalHash !== await fingerprint(destination)) {
      throw new Error('Destination already contains a different file')
    }
    assertUnchanged(await lstat(source), info)
    await unlink(source)
  } finally {
    await removeTemporaryFile(pending)
  }
}

async function publishVariant(root, folder, filename, source, info, ffmpeg) {
  const name = optimizedUploadName(folder, filename)
  const optimized = path.join(root, optimizedDirectory)
  const directory = path.join(optimized, folder)
  const pending = temporaryPath(directory, path.extname(name))
  await ensureDirectory(optimized)
  await ensureDirectory(directory)
  try {
    const encoded = folder === 'images'
      ? await encodeImage(source, pending)
      : await encodeAudio(source, pending, info.size, ffmpeg)
    if (!encoded) return null
    const size = (await lstat(pending)).size
    if (!size || size > info.size * 0.9) return null
    assertUnchanged(await lstat(source), info)
    await link(pending, path.join(directory, name)).catch((error) => { if (error.code !== 'EEXIST') throw error })
    return await findOptimizedUpload(root, folder, filename)
  } finally {
    await removeTemporaryFile(pending)
  }
}

function contains(parent, child) {
  const relative = path.relative(parent, child)
  return !relative || (!path.isAbsolute(relative) && relative !== '..' && !relative.startsWith(`..${path.sep}`))
}

async function main() {
  const { values } = parseArgs({ options: {
    apply: { type: 'boolean' },
    'archive-dir': { type: 'string' },
    'uploads-dir': { type: 'string', default: uploadRoot },
    'site-url': { type: 'string', default: `http://127.0.0.1:${process.env.PORT || 3007}` },
    ffmpeg: { type: 'string', default: 'ffmpeg' },
    help: { type: 'boolean' },
  } })
  if (values.help) {
    console.log('node scripts/optimize-uploads.mjs [--apply [--archive-dir PATH]] [--uploads-dir PATH] [--site-url URL] [--ffmpeg PATH]')
    return
  }
  if (values['archive-dir'] && !values.apply) throw new Error('--archive-dir requires --apply')
  const root = await realpath(values['uploads-dir'])
  const archive = values['archive-dir'] && await realpath(values['archive-dir'])
  if (archive && (contains(root, archive) || contains(archive, root))) {
    throw new Error('The archive directory must be separate from the uploads tree')
  }
  const siteUrl = new URL(values['site-url'])
  const response = await fetch(new URL('/api/site-settings', siteUrl), { signal: AbortSignal.timeout(10_000) })
  if (!response.ok) throw new Error(`Could not read site settings: HTTP ${response.status}`)
  const { settings } = await response.json()
  if (!settings || typeof settings !== 'object' || Array.isArray(settings)) throw new Error('Invalid site settings')
  const origin = process.env.WEB_ORIGIN || siteUrl.origin
  const protectedImages = new Set(imageSettings.map((key) => localUploadFilename(settings[key], 'images', origin)))
  const totals = { candidates: 0, candidateBytes: 0, optimized: 0, skipped: 0, transferBytesSaved: 0, archived: 0, archivedBytes: 0, failed: 0 }

  sharp.concurrency(1)
  for (const folder of folders) {
    const directory = path.join(root, folder)
    const info = await lstat(directory).catch((error) => { if (error.code !== 'ENOENT') throw error })
    if (!info) continue
    if (!info.isDirectory()) throw new Error(`Expected a directory: ${directory}`)
    const entries = await readdir(directory, { withFileTypes: true })
    for (const entry of entries) {
      const filename = entry.name
      if (!entry.isFile() || !optimizedUploadName(folder, filename) || (folder === 'images' && protectedImages.has(filename))) continue
      const source = path.join(directory, filename)
      try {
        const info = await lstat(source)
        if (!info.isFile() || info.size < (folder === 'images' ? MB : 5 * MB)) continue
        totals.candidates += 1
        totals.candidateBytes += info.size
        let variant = await findOptimizedUpload(root, folder, filename)
        if (!values.apply) {
          console.log(`${variant ? 'optimized' : 'candidate'} ${folder}/${filename} ${info.size} bytes`)
          continue
        }
        variant ||= await publishVariant(root, folder, filename, source, info, values.ffmpeg)
        if (!variant || variant.size > info.size * 0.9) {
          totals.skipped += 1
          continue
        }
        totals.optimized += 1
        totals.transferBytesSaved += info.size - variant.size
        console.log(`optimized ${folder}/${filename} ${info.size} -> ${variant.size} bytes`)
        if (archive && folder === 'audio') {
          await archiveOriginal({ source, info, folder, filename, size: variant.size, archive, siteUrl })
          totals.archived += 1
          totals.archivedBytes += info.size
        }
      } catch (error) {
        totals.failed += 1
        console.error(`failed ${folder}/${filename}: ${error.message}`)
      }
    }
  }
  console.log(JSON.stringify({ mode: values.apply ? 'apply' : 'scan', ...totals }))
  if (totals.failed) process.exitCode = 1
}

main().catch((error) => {
  console.error(error.message)
  process.exitCode = 1
})
