import sharp from 'sharp'

const MB = 1024 * 1024

function isAnimatedPng(buffer) {
  for (let offset = 8; offset + 8 <= buffer.length;) {
    const chunk = buffer.toString('ascii', offset + 4, offset + 8)
    if (chunk === 'acTL') return true
    if (chunk === 'IDAT') return false
    offset += buffer.readUInt32BE(offset) + 12
  }
  return false
}

export async function prepareImagePreview(buffer, { maxEdge = 2560, validateOriginal = false } = {}) {
  const image = sharp(buffer, { animated: true, limitInputPixels: 40_000_000, failOn: 'warning' })
  const metadata = await image.metadata()
  const animated = metadata.pages > 1 || (metadata.format === 'png' && isAnimatedPng(buffer))
  if (animated || (buffer.length < MB && Math.max(metadata.width, metadata.height) <= maxEdge)) {
    if (validateOriginal) await image.stats()
    return null
  }

  const preview = await image.rotate().resize(maxEdge, maxEdge, { fit: 'inside', withoutEnlargement: true })
    .webp({ quality: 82, effort: 4 }).toBuffer()
  return preview.length <= buffer.length * 0.9 ? preview : null
}
