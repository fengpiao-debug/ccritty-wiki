import { Router } from 'express'
import { normalizeNewsKind, publicPhotoAlbum, timelineEntries } from '@artist-wiki/content-types'
import { publicTimelinePage } from '../services/publicTimelineService.js'

const textParam = (value) => typeof value === 'string' ? value.trim() : ''
const visibleItems = (items) => (items || []).filter((item) => !item.deletedAt)

function latestItems(items, field, include) {
  return timelineEntries(visibleItems(items).filter((item) => item.title && include(item)), field)
    .filter(({ timestamp }) => timestamp !== null)
    .slice(0, 3)
    .map(({ item }) => item)
}

function latestNotes({ news, events }) {
  const releases = latestItems(news, 'publishedAt', (item) => normalizeNewsKind(item.newsKind) === '新歌发布')
  const shows = latestItems(events, 'startsAt', (item) => item.status !== 'cancelled')
  return {
    news: releases.map(({ id, title, publishedAt, newsKind }) => ({ id, title, publishedAt, newsKind })),
    events: shows.map(({ id, title, startsAt, status }) => ({ id, title, startsAt, status })),
  }
}

export function createPublicContentRouter({ read }) {
  const router = Router()

  router.get('/content', (request, response) => {
    const source = read()
    if (request.query.view === 'latest') return response.json(latestNotes(source))
    const content = Object.fromEntries(Object.entries(source).map(([key, value]) => [key, Array.isArray(value) ? visibleItems(value) : value]))
    content.photos = (content.photos || []).map(publicPhotoAlbum)
    if (request.query.view === 'summary') {
      // 近讯只需六条文字；未来活动统计仍需所有演出的日期及状态。
      const latest = latestNotes(source)
      const titles = new Map(latest.events.map(({ id, title }) => [id, title]))
      content.news = latest.news
      content.events = (content.events || []).map(({ id, startsAt, status }) => ({ id, startsAt, status, title: titles.get(id) }))
    }
    response.json(content)
  })

  router.get('/events/:id', (request, response) => {
    const event = read().events?.find((item) => item.id === request.params.id && !item.deletedAt)
    response.set('Cache-Control', 'no-store')
    if (!event) return response.status(404).json({ message: '演出不存在或已下架' })
    response.json(event)
  })

  router.get('/timeline/:type', (request, response) => {
    const { type } = request.params
    if (!['news', 'events'].includes(type)) return response.status(404).json({ message: '栏目不存在' })
    const offset = Number(request.query.offset ?? 0)
    const limit = Number(request.query.limit ?? 12)
    if (!Number.isSafeInteger(offset) || offset < 0 || !Number.isInteger(limit) || limit < 1 || limit > 50) {
      return response.status(400).json({ message: '分页参数不正确' })
    }
    const query = textParam(request.query.q)
    const tag = textParam(request.query.tag)
    const kind = textParam(request.query.kind)
    const sortOrder = request.query.sort === 'asc' ? 'asc' : 'desc'
    const timeZone = textParam(request.query.timeZone) || 'Asia/Shanghai'
    try { new Intl.DateTimeFormat('zh-CN', { timeZone }) }
    catch { return response.status(400).json({ message: '时区参数不正确' }) }
    response.set('Cache-Control', 'no-store').json(publicTimelinePage(read()[type], type, { q: query, tag, kind, sort: sortOrder, timeZone, offset, limit }))
  })

  return router
}
