import test from 'node:test'
import assert from 'node:assert/strict'
import express from 'express'
import { createPublicContentRouter } from './publicContent.js'

test('首页和轮播刷新各取三条有效新歌和演出，保留全部活动统计且不返回正文和图片', async (t) => {
  const source = {
    news: [
      { id: 'mv', newsKind: 'MV发布', publishedAt: '2026-11-11' },
      ...[2, 4, 1, 5, 3].map((id) => ({ id, newsKind: ' 新歌发布 ', publishedAt: `2026-02-0${id}`, deletedAt: id === 5 ? '2026-02-06' : '' })),
    ].map((item) => ({ ...item, title: '歌曲', markdown: '正文', cover: '封面' })),
    events: [
      { id: 'cancelled', status: 'cancelled', startsAt: '2026-11-11' },
      { id: 'pending', status: 'pending' },
      ...[1, 4, 2, 3].map((id) => ({ id, startsAt: `2026-01-0${id}` })),
    ].map((item) => ({ ...item, title: '演出', markdown: '正文', cover: '海报' })),
  }
  const app = express()
  app.use(createPublicContentRouter({ read: () => source }))
  const server = app.listen(0, '127.0.0.1')
  t.after(() => server.close())
  await new Promise((resolve) => server.once('listening', resolve))
  const get = async (view) => (await fetch(`http://127.0.0.1:${server.address().port}/content?view=${view}`)).json()
  const summary = await get('summary')
  const latest = await get('latest')
  assert.deepEqual(latest.news.map((item) => item.id), [4, 3, 2])
  assert.deepEqual(latest.events.map((item) => item.id), [4, 3, 2])
  assert.deepEqual(summary.news, latest.news)
  assert.equal(summary.events.length, 6)
  assert.deepEqual(summary.events.filter((item) => item.title).map((item) => item.id).sort(), [2, 3, 4])
  assert.doesNotMatch(JSON.stringify([latest, summary]), /markdown|cover/)
})
