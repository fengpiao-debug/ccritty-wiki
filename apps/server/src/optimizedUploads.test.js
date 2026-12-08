import assert from 'node:assert/strict'
import { once } from 'node:events'
import { mkdir, mkdtemp, rm, unlink, writeFile } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { test } from 'node:test'
import express from 'express'
import sharp from 'sharp'
import { optimizedDirectory, serveOptimizedUploads } from './services/optimizedUploads.js'
import { readUploadFileSizes } from './services/uploadFileSizes.js'
import { prepareUpload, saveUpload } from './services/uploadService.js'

test('keeps the uploaded original and serves smaller image previews by default', async (context) => {
  const root = await mkdtemp(path.join(os.tmpdir(), 'wiki-image-'))
  const app = express()
  app.use('/uploads', serveOptimizedUploads(root), express.static(root))
  const server = app.listen(0, '127.0.0.1')
  context.after(async () => {
    await new Promise((resolve) => server.close(resolve))
    await rm(root, { recursive: true, force: true })
  })
  await once(server, 'listening')
  const address = `http://127.0.0.1:${server.address().port}`
  const original = await sharp({ create: { width: 3200, height: 1500, channels: 3, background: '#003459' } })
    .png({ compressionLevel: 0 }).toBuffer()
  const prepared = await prepareUpload({ originalname: 'photo.png', mimetype: 'image/png', buffer: original }, 'image')
  assert.equal(prepared.ok, true)
  const { url } = await saveUpload(prepared, 'image', root)
  const originalUrl = url.replace('/uploads/', '/uploads/original/')
  const display = await fetch(address + url)
  assert.equal(display.headers.get('content-type'), 'image/webp')
  const thumbnail = Buffer.from(await display.arrayBuffer())
  assert.equal((await sharp(thumbnail).metadata()).width, 2560)
  assert.equal((await readUploadFileSizes([url], 'images', { root })).get(url), thumbnail.length)
  const full = await fetch(address + originalUrl)
  assert.equal(full.headers.get('content-type'), 'image/png')
  assert.deepEqual(Buffer.from(await full.arrayBuffer()), original)

  const legacyUrl = '/uploads/images/old.png'
  await writeFile(path.join(root, 'images', 'old.png'), original)
  for (const url of [legacyUrl, '/uploads/original/images/old.png']) {
    const response = await fetch(address + url)
    assert.equal(response.status, 200)
    assert.deepEqual(Buffer.from(await response.arrayBuffer()), original)
  }
})

test('old URLs keep serving the compressed file and byte ranges after archiving their originals', async (context) => {
  const root = await mkdtemp(path.join(os.tmpdir(), 'wiki-optimized-'))
  const app = express()
  app.use('/uploads', serveOptimizedUploads(root), express.static(root))
  const server = app.listen(0, '127.0.0.1')
  context.after(async () => {
    await new Promise((resolve) => server.close(resolve))
    await rm(root, { recursive: true, force: true })
  })
  await once(server, 'listening')
  const url = '/uploads/audio/old.wav?cache=1'
  const address = `http://127.0.0.1:${server.address().port}`
  const original = path.join(root, 'audio', 'old.wav')
  const variant = path.join(root, optimizedDirectory, 'audio', 'old.wav.mp3')
  await mkdir(path.dirname(original))
  await mkdir(path.dirname(variant), { recursive: true })
  await writeFile(original, 'original audio')
  assert.equal(await (await fetch(address + url)).text(), 'original audio')
  await writeFile(variant, 'abcdef')
  await unlink(original)

  const head = await fetch(address + url, { method: 'HEAD' })
  assert.equal(head.status, 200)
  assert.equal(head.headers.get('content-type'), 'audio/mpeg')
  assert.equal(head.headers.get('content-length'), '6')
  assert.equal((await readUploadFileSizes([url], 'audio', { root })).get(url), 6)

  const partial = await fetch(address + url, { headers: { Range: 'bytes=2-4' } })
  assert.equal(partial.status, 206)
  assert.equal(partial.headers.get('content-range'), 'bytes 2-4/6')
  assert.equal(await partial.text(), 'cde')
  const invalid = await fetch(address + url, { headers: { Range: 'bytes=20-' } })
  assert.equal(invalid.status, 416)
  assert.equal(invalid.headers.get('content-range'), 'bytes */6')
  const hidden = await fetch(`${address}/uploads/.optimized/audio/old.wav.mp3`)
  assert.equal(hidden.status, 404)
  await hidden.text()
})
