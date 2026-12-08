import { closeTrack, decodeTrack, openTrack } from '@mgz-dev/alac'
import { AudioSample, AudioSampleSource } from 'mediabunny'

export async function encodeAlac(data, output, quality, signal) {
  const track = openTrack(new Uint8Array(data))
  if (!track) throw new Error('Missing ALAC track')
  try {
    const { bits, bytesPerSample, channels, sampleRate, samples } = track
    if (![16, 24].includes(bits) || channels > 2) throw new Error('Unsupported ALAC track')
    const source = new AudioSampleSource({ codec: 'mp3', quality, transform: { sampleRate: 44100 } })
    output.addAudioTrack(source)
    await output.start()
    const bytesPerChannel = bits / 8
    for (let start = 0; start < samples; start += sampleRate) {
      signal?.throwIfAborted()
      const count = Math.min(sampleRate, samples - start)
      const pcm = decodeTrack(track, start, count)
      if (pcm.byteLength !== count * bytesPerSample) throw new Error('Incomplete ALAC samples')
      const sampleData = new DataView(pcm.buffer, pcm.byteOffset, pcm.byteLength)
      const data = new Float32Array(count * channels)
      for (let index = 0; index < data.length; index++) {
        const offset = index * bytesPerChannel
        data[index] = bits === 16 ? sampleData.getInt16(offset, true) / 32768 :
          (sampleData.getUint16(offset, true) | (sampleData.getInt8(offset + 2) << 16)) / 8388608
      }
      const sample = new AudioSample({ data, numberOfChannels: channels, sampleRate, timestamp: start / sampleRate, format: 'f32' })
      try {
        await source.add(sample)
      } finally {
        sample.close()
      }
    }
  } finally {
    closeTrack(track)
  }
}
