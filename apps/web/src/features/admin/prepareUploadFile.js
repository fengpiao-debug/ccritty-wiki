import { UPLOAD_TYPES, validateUploadMetadata } from '@artist-wiki/content-types'

const MB = 1024 * 1024
const losslessExtensions = ['.flac', '.wav', '.m4a']
const extensionOf = (file) => file.name.slice(file.name.lastIndexOf('.')).toLowerCase()

export function validateUploadSelection(file, category) {
  if (category === 'audio' && losslessExtensions.includes(extensionOf(file)) && file.size > UPLOAD_TYPES.audio.maxSize) {
    const error = validateUploadMetadata({ name: file.name, size: UPLOAD_TYPES.audio.maxSize }, category)
    return error || (file.size > 60 * MB ? '音频原文件超过 60MB 限制' : '')
  }
  return validateUploadMetadata(file, category)
}

export async function prepareUploadFile(file, category, { signal, onPreparing } = {}) {
  signal?.throwIfAborted()
  const invalid = validateUploadSelection(file, category)
  if (invalid) throw new Error(invalid)

  const extension = extensionOf(file)
  let prepared = file
  if (file.size > MB && category === 'audio' && losslessExtensions.includes(extension)) {
    onPreparing?.(true)
    signal?.throwIfAborted()
    const { compressAudio } = await import('./compressAudio')
    signal?.throwIfAborted()
    prepared = await compressAudio(file, extension, signal)
  }

  signal?.throwIfAborted()
  const error = validateUploadMetadata(prepared, category)
  if (error) throw new Error(error)
  return prepared
}
