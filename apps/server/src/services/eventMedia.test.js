import test from 'node:test'
import assert from 'node:assert/strict'
import { validateEventMedia } from './eventMedia.js'

test('旧演出可保留歌单，新演出可添加购票链接、返图与关联内容', () => {
  assert.equal(validateEventMedia({ markdown: '**歌单：**\n1. 遇萤' }), '')
  assert.equal(validateEventMedia({
    ticketUrl: 'https://example.org/show',
    performers: 'CRITTY',
    images: [{ id: 'first', url: '/uploads/images/show.webp' }],
    songIds: ['song-1'],
    videoIds: [],
  }), '')
})

test('拒绝无效的购票与返图地址、重复的返图或曲目编号', () => {
  const image = { id: 'first', url: '/uploads/images/show.webp' }
  assert.match(validateEventMedia({ ticketUrl: 'file:///tickets' }), /购票链接/)
  assert.match(validateEventMedia({ images: [{ ...image, url: '/missing' }] }), /返图地址/)
  assert.match(validateEventMedia({ images: [image, image] }), /返图编号/)
  assert.match(validateEventMedia({ songIds: ['one', 'one'] }), /歌曲/)
  assert.match(validateEventMedia({ videoIds: 'video-1' }), /视频/)
})
