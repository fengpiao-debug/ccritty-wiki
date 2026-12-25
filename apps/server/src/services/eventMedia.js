import { MAX_ALBUM_IMAGES, safeMvUrl } from '@artist-wiki/content-types'
import { validateImageAssetUrl } from './imageAssetService.js'

export function validateEventMedia(event) {
  if (event.ticketUrl && !safeMvUrl(event.ticketUrl)) return '购票链接需要是有效的 HTTP 或 HTTPS 地址'
  if (event.performers != null && typeof event.performers !== 'string') return '请填写演出嘉宾姓名'
  for (const ids of [event.songIds, event.videoIds]) {
    if (ids === undefined) continue
    if (!Array.isArray(ids) || ids.some((id) => typeof id !== 'string' || !id.trim()) || new Set(ids).size !== ids.length) {
      return '请检查关联的歌曲和视频编号'
    }
  }
  if (event.images === undefined) return ''
  if (!Array.isArray(event.images) || event.images.length > MAX_ALBUM_IMAGES) return '请检查演出返图数量'
  const seen = new Set()
  for (const image of event.images) {
    if (typeof image?.id !== 'string' || !image.id || seen.has(image.id)) return '返图编号不能为空或重复'
    seen.add(image.id)
    if (typeof image.url !== 'string' || !image.url.trim() || validateImageAssetUrl(image.url)) return '请检查返图地址'
    if (image.description != null && (typeof image.description !== 'string' || image.description.length > 2000)) return '返图说明最多 2000 字'
  }
  return ''
}
