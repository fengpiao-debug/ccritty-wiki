import assert from 'node:assert/strict'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { test } from 'node:test'
import { readUploadFileSizes } from './services/uploadFileSizes.js'

test('reads sizes for current local files, including legacy URLs, without fetching external URLs', async (context) => {
  const root = await mkdtemp(path.join(os.tmpdir(), 'wiki-upload-size-'))
  context.after(() => rm(root, { recursive: true, force: true }))
  const images = path.join(root, 'images')
  const audio = path.join(root, 'audio')
  await Promise.all([mkdir(images), mkdir(audio)])
  await Promise.all([
    writeFile(path.join(images, 'old-cover.png'), Buffer.alloc(1024)),
    writeFile(path.join(audio, 'track.flac'), Buffer.alloc(4096)),
    mkdir(path.join(images, 'directory.jpg')),
  ])

  const origin = 'https://wiki.example'
  const valid = ['/uploads/images/old-cover.png', '/uploads/images/old-cover.png?v=1', `${origin}/uploads/images/old-cover.png`]
  const unknown = [undefined, '/uploads/images/missing.png', '/uploads/images/directory.jpg',
    'https://external.example/uploads/images/old-cover.png', '/uploads/images/../audio/track.flac', '/uploads/images/%2e%2e/audio/track.flac']
  const imageSizes = await readUploadFileSizes([...valid, ...unknown], 'images', { root, origin })
  for (const url of valid) assert.equal(imageSizes.get(url), 1024)
  for (const url of unknown) assert.equal(imageSizes.get(url), null)

  const trackUrl = '/uploads/audio/track.flac'
  const audioSizes = await readUploadFileSizes([trackUrl, valid[0]], 'audio', { root, origin })
  assert.equal(audioSizes.get(trackUrl), 4096)
  assert.equal(audioSizes.get(valid[0]), null)
  await writeFile(path.join(audio, 'track.flac'), Buffer.alloc(512))
  assert.equal((await readUploadFileSizes([trackUrl], 'audio', { root, origin })).get(trackUrl), 512)
})
