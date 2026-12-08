import { afterEach, expect, it, vi } from 'vitest'
import { uploadFile } from './uploadApi'
import { validateUploadSelection } from './prepareUploadFile'

afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

function mockUpload() {
  const request = { open: vi.fn(), upload: {}, status: 200, responseText: '{"url":"/image.webp"}' }
  request.send = vi.fn(() => request.onload())
  vi.stubGlobal('XMLHttpRequest', class { constructor() { return request } })
  return request
}

it('sends the original image to generate the preview on the server', async () => {
  const request = mockUpload()
  const original = new File([new Uint8Array(2 * 1024 * 1024)], '封面.jpg', { type: 'image/jpeg' })
  await expect(uploadFile(original, 'cover')).resolves.toEqual({ url: '/image.webp' })

  const sent = request.send.mock.calls[0][0].get('file')
  expect(sent).toBe(original)
})

it('uploads an image with a hash in its filename without renaming it', async () => {
  const request = mockUpload()
  const original = new File(['image'], 'doubaom-invite-avatar.4c87ed4b.png', { type: 'image/png' })
  await expect(uploadFile(original, 'image')).resolves.toEqual({ url: '/image.webp' })
  expect(request.send.mock.calls[0][0].get('file')).toBe(original)
})

it('does not start a network request when compression is cancelled', async () => {
  const request = mockUpload()
  const controller = new AbortController()
  const file = new File([new Uint8Array(2 * 1024 * 1024)], 'song.flac')
  await expect(uploadFile(file, 'audio', {
    signal: controller.signal,
    onPreparing: () => controller.abort(),
  })).rejects.toMatchObject({ name: 'AbortError' })
  expect(request.send).not.toHaveBeenCalled()
})

it('allows larger audio sources only when they can be considered for compression', () => {
  const size = 35 * 1024 * 1024
  expect(validateUploadSelection({ name: 'song.flac', size }, 'audio')).toBe('')
  expect(validateUploadSelection({ name: 'song.wav', size }, 'audio')).toBe('')
  expect(validateUploadSelection({ name: 'song.mp3', size }, 'audio')).toMatch(/25MB/)
  expect(validateUploadSelection({ name: 'song.flac', size: size * 2 }, 'audio')).toMatch(/60MB/)
  expect(validateUploadSelection({ name: 'song.exe.flac', size }, 'audio')).toMatch(/双重扩展名/)
})
