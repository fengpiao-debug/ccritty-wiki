import { AudioBufferSource, BufferTarget, Mp3OutputFormat, Output, Quality } from 'mediabunny'
import { parseBlob } from 'music-metadata'

const bitrate = 192_000

function decodeWaveTag(value) {
  if (!/^[\u0000-\u00ff]*[\u0080-\u00ff][\u0000-\u00ff]*$/u.test(value)) return value
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(Uint8Array.from(value, (character) => character.charCodeAt(0)))
  } catch {
    return value
  }
}

async function encodeBrowserAudio(data, output, quality, signal) {
  const decoder = new OfflineAudioContext(1, 1, 44100)
  const audio = await decoder.decodeAudioData(data)
  signal?.throwIfAborted()
  const source = new AudioBufferSource({
    codec: 'mp3', quality,
    transform: { numberOfChannels: Math.min(audio.numberOfChannels, 2) },
  })
  output.addAudioTrack(source)
  await output.start()
  await source.add(audio)
}

export async function compressAudio(file, extension, signal) {
  const metadata = await parseBlob(file, { skipCovers: true }).catch(() => null)
  signal?.throwIfAborted()
  if (extension === '.m4a' && metadata?.format.lossless !== true) return file

  const { duration } = metadata?.format || {}
  if (duration > 0 && duration * bitrate / 8 >= file.size) return file

  const target = new BufferTarget()
  const output = new Output({ format: new Mp3OutputFormat(), target })
  const abort = () => { void output.cancel() }
  try {
    const { registerMp3Encoder } = await import('@mediabunny/mp3-encoder')
    signal?.throwIfAborted()
    const data = await file.arrayBuffer()
    signal?.throwIfAborted()
    registerMp3Encoder()
    const quality = new Quality({ bitrate, bitrateMode: 'constant' })
    const { title, artist, artists, album, year, genre } = metadata?.common || {}
    const tag = (value) => extension === '.wav' ? decodeWaveTag(value) : value
    const tags = {}
    if (title) tags.title = tag(title)
    if (artist || artists?.length) tags.artist = tag(artist || artists.join(' / '))
    if (album) tags.album = tag(album)
    if (year >= 1 && year <= 9999) tags.date = new Date(`${String(year).padStart(4, '0')}-01-01T00:00:00.000Z`)
    if (genre?.length) tags.genre = tag(genre.join(' / '))
    output.setMetadataTags(tags)
    signal?.addEventListener('abort', abort, { once: true })
    if (metadata?.format.codec === 'ALAC' && metadata.format.numberOfChannels <= 2 && [16, 24].includes(metadata.format.bitsPerSample)) {
      const { encodeAlac } = await import('./encodeAlac')
      signal?.throwIfAborted()
      await encodeAlac(data, output, quality, signal)
    } else {
      await encodeBrowserAudio(data, output, quality, signal)
    }
    signal?.throwIfAborted()
    await output.finalize()
    signal?.throwIfAborted()

    if (!target.buffer?.byteLength) throw new Error('Empty MP3')
    if (target.buffer.byteLength >= file.size) return file
    return new File([target.buffer], file.name.replace(/\.[^.]+$/, '.mp3'), { type: 'audio/mpeg' })
  } catch {
    if (output.state !== 'finalized') await output.cancel()
    signal?.throwIfAborted()
    throw new Error('浏览器无法压缩此音频，请选择 MP3 文件后重试')
  } finally {
    signal?.removeEventListener('abort', abort)
  }
}
