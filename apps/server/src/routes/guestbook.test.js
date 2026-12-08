import test from 'node:test'
import assert from 'node:assert/strict'
import { once } from 'node:events'
import express from 'express'
import sharp from 'sharp'
import { createGuestbookRouter } from './guestbook.js'
import { renderGuestbookMarkdown } from '@artist-wiki/markdown'

const owner = 'a'.repeat(64)
const stranger = 'b'.repeat(64)
async function setup(t) {
  const messages = []
  const assets = new Map()
  const app = express()
  app.use(express.json())
  app.use('/api', createGuestbookRouter({
    authenticateUser: [(req, res, next) => {
      if (!req.get('X-Test-Role')) return res.status(401).end()
      req.actor = { role: req.get('X-Test-Role'), username: 'reviewer' }; next()
    }],
    store: {
      async list({ owner, status = 'approved', page = 1, featuredOnly = false, admin }) {
        const selected = messages.filter(item => (owner ? item.owner === owner : item.status === status) && (!featuredOnly || (item.featured && item.status === 'approved')))
        return { items: selected.slice((page - 1) * 10, page * 10).map(({ owner, ip, ...item }) => admin ? { ...item, ip } : item), total: selected.length, page }
      },
      async create(message, uploads) {
        messages.unshift({ ...message, assets: uploads.map(({ id, kind }) => ({ id, kind })) })
        uploads.forEach(asset => assets.set(asset.id, { ...asset, messageId: message.id }))
      },
      async asset(id) {
        const asset = assets.get(id)
        if (!asset) return undefined
        const message = messages.find(item => item.id === asset.messageId)
        return { ...asset, owner: message.owner, status: message.status }
      },
      async review(id, status, actor) {
        const message = messages.find(item => item.id === id)
        if (!message) return false
        message.status = status; message.reviewedBy = actor
        if (status !== 'approved') message.featured = false
        return true
      },
      async setFeatured(id, featured) {
        const message = messages.find(item => item.id === id && item.status === 'approved')
        if (!message) return false
        message.featured = featured; return true
      },
      async remove(id) {
        const index = messages.findIndex(item => item.id === id)
        if (index < 0) return false
        messages.splice(index, 1)
        for (const [key, asset] of assets) if (asset.messageId === id) assets.delete(key)
        return true
      },
      async interact(id, owner, action, value) {
        const item = messages.find(row => row.id === id && row.status === 'approved')
        if (!item) return null
        if (action === 'like') return { liked: value, likeCount: value ? 1 : 0 }
        return { reported: true }
      },
      async resolveReports(id, action) {
        const message = messages.find(item => item.id === id)
        if (!message) return false
        if (action === 'withdraw') message.status = 'rejected'
        return true
      },
    },
  }))
  const server = app.listen(0, '127.0.0.1'); await once(server, 'listening')
  t.after(() => new Promise(resolve => server.close(resolve)))
  const request = (path, { key, role, body, method = 'GET', headers } = {}) => fetch(`http://127.0.0.1:${server.address().port}/api${path}`, {
    method, headers: { ...(key ? { 'X-Guest-Key': key } : {}), ...(role ? { 'X-Test-Role': role } : {}), ...(body && !(body instanceof FormData) ? { 'Content-Type': 'application/json' } : {}), ...headers },
    ...(body ? { body: body instanceof FormData ? body : JSON.stringify(body) } : {}),
  })
  return { request, messages }
}

test('pending messages and attachments stay private until approval; withdrawal removes public access', async t => {
  const { request } = await setup(t)
  const png = await sharp({ create: { width: 2, height: 2, channels: 4, background: '#ff0000' } }).png().toBuffer()
  const body = new FormData()
  body.append('markdown', '**你好** 😊')
  body.append('kinds', '["emoji"]'); body.append('files', new Blob([png], { type: 'image/png' }), '表情.png')
  const submitted = await request('/guestbook', { key: owner, body, method: 'POST' })
  assert.equal(submitted.status, 201)
  const { item } = await submitted.json()
  assert.equal(item.status, 'pending'); assert.equal(item.owner, undefined)
  assert.equal(item.nickname, `果冻${Date.parse(item.createdAt)}`)
  assert.ok(!('ip' in item)); assert.ok(!('ipLocation' in item))
  const assetPath = `/guestbook/assets/${item.assets[0].id}`
  assert.equal((await request('/guestbook')).headers.get('cache-control'), 'no-store')
  assert.equal((await (await request('/guestbook')).json()).items.length, 0)
  assert.equal((await (await request('/guestbook/mine', { key: stranger })).json()).items.length, 0)
  assert.equal((await (await request('/guestbook/mine', { key: owner })).json()).items[0].id, item.id)
  assert.equal((await request(assetPath)).status, 404)
  assert.equal((await request(assetPath, { key: stranger })).status, 404)
  const ownImage = await request(assetPath, { key: owner })
  assert.equal(ownImage.status, 200); assert.equal(ownImage.headers.get('content-type'), 'image/webp')
  assert.equal((await request('/admin/guestbook')).status, 401)
  assert.equal((await request(`/admin/guestbook/${item.id}`, { method: 'PATCH', body: { status: 'approved' } })).status, 401)
  assert.equal((await request(`/admin${assetPath}`)).status, 401)
  assert.equal((await request(`/admin${assetPath}`, { role: 'admin' })).status, 200)
  assert.equal((await request(`/admin${assetPath}`, { role: 'editor' })).status, 200)
  const moderation = await request('/admin/guestbook', { role: 'editor' })
  assert.equal(moderation.status, 200)
  const { items: [reviewItem] } = await moderation.json()
  assert.equal(reviewItem.ip, '127.0.0.1')
  assert.equal(reviewItem.ipLocation, null)
  assert.equal((await request(`/admin/guestbook/${item.id}`, { role: 'editor', method: 'PATCH', body: { status: 'approved' } })).status, 200)
  assert.equal((await (await request('/guestbook')).json()).items[0].id, item.id)
  assert.equal((await request(assetPath)).status, 200)
  assert.equal((await request(`/admin/guestbook/${item.id}`, { role: 'admin', method: 'PATCH', body: { status: 'rejected' } })).status, 200)
  assert.equal((await (await request('/guestbook')).json()).total, 0)
  assert.equal((await request(assetPath)).status, 404)
  assert.equal((await request(assetPath, { key: owner })).status, 200)
})

test('guestbook accepts a hashed image filename and stores a re-encoded private attachment', async t => {
  const { request } = await setup(t)
  const png = await sharp({ create: { width: 2, height: 2, channels: 4, background: '#ff0000' } }).png().toBuffer()
  const body = new FormData()
  body.append('markdown', '图片上传测试')
  body.append('kinds', '["image"]')
  body.append('files', new Blob([png], { type: 'image/png' }), 'doubaom-invite-avatar.4c87ed4b.png')
  const response = await request('/guestbook', { key: owner, body, method: 'POST' })
  assert.equal(response.status, 201)
  const { item } = await response.json()
  assert.equal(item.status, 'pending')
  assert.equal(item.assets.length, 1)
  const assetPath = `/guestbook/assets/${item.assets[0].id}`
  assert.equal((await request(assetPath)).status, 404)
  const asset = await request(assetPath, { key: owner })
  assert.equal(asset.status, 200)
  assert.equal(asset.headers.get('content-type'), 'image/webp')
  assert.equal((await sharp(Buffer.from(await asset.arrayBuffer())).metadata()).format, 'webp')
})

test('server controls status and owner and rejects invalid submissions and disguised uploads', async t => {
  const { request, messages } = await setup(t)
  const body = { nickname: ' 访客 ', markdown: '留言', status: 'approved', featured: true, owner: stranger, ip: '8.8.8.8', ipLocation: '伪造属地' }
  assert.equal((await request('/guestbook', { body, method: 'POST' })).status, 400)
  assert.equal((await request('/guestbook', { key: owner, body, method: 'POST', headers: { 'X-Forwarded-For': '8.8.8.8' } })).status, 201)
  assert.equal(messages[0].status, 'pending'); assert.notEqual(messages[0].owner, stranger); assert.equal(messages[0].nickname, '访客')
  assert.equal(messages[0].ip, '127.0.0.1'); assert.equal(messages[0].ipLocation, undefined)
  assert.equal(messages[0].featured, false)
  for (const invalid of [{ ...body, markdown: '' }, { ...body, markdown: 'x'.repeat(5001) }, { ...body, kinds: '{}' }]) {
    assert.equal((await request('/guestbook', { key: owner, body: invalid, method: 'POST' })).status, 400)
  }
  for (const nickname of [[], '字'.repeat(41), '多行\n昵称']) {
    assert.equal((await request('/guestbook', { key: owner, body: { ...body, nickname }, method: 'POST' })).status, 400)
  }
  const blankNickname = await request('/guestbook', { key: owner, body: { ...body, nickname: '　 ' }, method: 'POST' })
  assert.equal(blankNickname.status, 201)
  const { item } = await blankNickname.json()
  assert.equal(item.nickname, `果冻${Date.parse(item.createdAt)}`)
  const file = new FormData()
  file.append('nickname', '访客'); file.append('markdown', '测试'); file.append('kinds', '["image"]')
  file.append('files', new Blob(['<script>alert(1)</script>'], { type: 'image/png' }), 'fake.png')
  assert.equal((await request('/guestbook', { key: owner, body: file, method: 'POST' })).status, 400)
  assert.equal((await request('/admin/guestbook/missing', { role: 'admin', body: { status: 'approved' }, method: 'PATCH' })).status, 404)
  assert.equal((await request('/admin/guestbook/missing', { role: 'admin', body: { status: 'pending' }, method: 'PATCH' })).status, 400)
  assert.equal(messages.length, 2)
})

test('a nickname submission still accepts all four attachments', async t => {
  const { request } = await setup(t)
  const png = await sharp({ create: { width: 2, height: 2, channels: 4, background: '#ff0000' } }).png().toBuffer()
  const body = new FormData()
  body.append('nickname', '果冻访客'); body.append('markdown', ''); body.append('kinds', '["image","image","image","image"]')
  for (let index = 0; index < 4; index++) body.append('files', new Blob([png], { type: 'image/png' }), `photo-${index}.png`)
  const response = await request('/guestbook', { key: owner, body, method: 'POST' })
  assert.equal(response.status, 201)
  const { item } = await response.json()
  assert.equal(item.nickname, '果冻访客'); assert.equal(item.assets.length, 4)
})

test('submission rate limiting applies across visitor keys', async t => {
  const { request } = await setup(t)
  for (let i = 0; i < 12; i++) assert.equal((await request('/guestbook', { key: owner, method: 'POST', body: { nickname: '访客', markdown: '你好' } })).status, 201)
  assert.equal((await request('/guestbook', { key: stranger, method: 'POST', body: { nickname: '访客', markdown: '你好' } })).status, 429)
})

test('Markdown supports formatting while blocking raw HTML, script URLs and unreviewed remote images', () => {
  const html = renderGuestbookMarkdown('**你好** 😊\n\n<script>alert(1)</script>\n\n[点击](javascript:alert(1))\n\n![替换图片](https://example.com/tracker.png)')
  assert.match(html, /<strong>你好<\/strong>/)
  assert.ok(!html.includes('<script>')); assert.ok(!html.includes('href="javascript:')); assert.ok(!html.includes('<img'))
})

test('authenticated CMS users can feature or delete messages; removing content also removes its attachments', async t => {
  const { request } = await setup(t)
  const png = await sharp({ create: { width: 2, height: 2, channels: 4, background: '#fff' } }).png().toBuffer()
  const body = new FormData()
  body.append('markdown', '精选测试'); body.append('kinds', '["image"]')
  body.append('files', new Blob([png], { type: 'image/png' }), 'test.png')
  const { item } = await (await request('/guestbook', { key: owner, body, method: 'POST' })).json()
  const route = `/admin/guestbook/${item.id}`
  assert.equal((await request(`${route}/featured`, { role: 'editor', method: 'PATCH', body: { featured: true } })).status, 409)
  assert.equal((await request(`${route}/featured`, { role: 'admin', method: 'PATCH', body: { featured: true } })).status, 409)
  await request(route, { role: 'editor', method: 'PATCH', body: { status: 'approved' } })
  assert.equal((await request(`${route}/featured`, { role: 'admin', method: 'PATCH', body: { featured: 'true' } })).status, 400)
  assert.equal((await request(`${route}/featured`, { role: 'editor', method: 'PATCH', body: { featured: true } })).status, 200)
  assert.equal((await (await request('/guestbook?featured=1')).json()).items[0].featured, true)
  assert.equal((await (await request('/admin/guestbook?status=featured', { role: 'editor' })).json()).total, 1)
  await request(route, { role: 'editor', method: 'PATCH', body: { status: 'rejected' } })
  assert.equal((await (await request('/guestbook?featured=1')).json()).total, 0)
  const mine = await (await request('/guestbook/mine', { key: owner })).json()
  assert.equal(mine.items[0].featured, false)
  assert.equal((await request(route, { role: 'editor', method: 'DELETE' })).status, 200)
  assert.equal((await (await request('/guestbook/mine', { key: owner })).json()).total, 0)
  assert.equal((await request(`/guestbook/assets/${item.assets[0].id}`, { key: owner })).status, 404)
  assert.equal((await request(`/admin/guestbook/assets/${item.assets[0].id}`, { role: 'editor' })).status, 404)
  assert.equal((await request(route, { role: 'admin', method: 'DELETE' })).status, 404)
})

test('active SVG, HTML renamed as images, oversized images, and too many attachments are rejected', async t => {
  const { request } = await setup(t)
  const png = await sharp({ create: { width: 2, height: 2, channels: 4, background: '#fff' } }).png().toBuffer()
  for (const [name, type, data, count] of [
    ['attack.svg', 'image/svg+xml', '<svg onload="alert(1)"></svg>', 1],
    ['attack.png', 'image/png', '<img src=x onerror="alert(1)">', 1],
    ['large.png', 'image/png', Buffer.alloc(2 * 1024 * 1024 + 1), 1],
    ['test.png', 'image/png', png, 5],
  ]) {
    const body = new FormData(); body.append('markdown', '安全测试'); body.append('kinds', JSON.stringify(Array(count).fill('image')))
    for (let i = 0; i < count; i++) body.append('files', new Blob([data], { type }), name)
    assert.equal((await request('/guestbook', { key: owner, method: 'POST', body })).status, 400)
  }
  assert.equal((await (await request('/guestbook/mine', { key: owner })).json()).total, 0)
})

test('anonymous interactions validate inputs, hide private messages, and allow authenticated staff to resolve reports', async t => {
  const { request } = await setup(t)
  const { item } = await (await request('/guestbook', { key: owner, method: 'POST', body: { markdown: '匿名互动测试' } })).json()
  const path = `/guestbook/${item.id}`
  assert.equal((await request(`${path}/like`, { method: 'PUT', body: { liked: true } })).status, 400)
  assert.equal((await request(`${path}/like`, { key: owner, method: 'PUT', body: { liked: 'yes' } })).status, 400)
  assert.equal((await request(`${path}/report`, { key: owner, method: 'POST', body: { reason: '<script>alert(1)</script>' } })).status, 400)
  assert.equal((await request(`${path}/like`, { key: owner, method: 'PUT', body: { liked: true } })).status, 404)
  assert.equal((await request(`${path}/report`, { key: stranger, method: 'POST', body: { reason: 'spam' } })).status, 404)
  assert.equal((await request(`/admin${path}/reports`, { method: 'PATCH', body: { action: 'withdraw' } })).status, 401)
  await request(`/admin${path}`, { role: 'admin', method: 'PATCH', body: { status: 'approved' } })
  assert.equal((await request(`${path}/like`, { key: owner, method: 'PUT', body: { liked: true } })).status, 200)
  assert.equal((await request(`${path}/report`, { key: stranger, method: 'POST', body: { reason: 'spam' } })).status, 200)
  assert.equal((await request(`/admin${path}/reports`, { role: 'admin', method: 'PATCH', body: { action: 'delete' } })).status, 400)
  assert.equal((await request(`/admin${path}/reports`, { role: 'editor', method: 'PATCH', body: { action: 'withdraw' } })).status, 200)
  assert.equal((await (await request('/guestbook')).json()).total, 0)
})

test('interaction rate limiting also applies when anonymous keys change', async t => {
  const { request } = await setup(t)
  for (let i = 0; i < 120; i++) assert.equal((await request('/guestbook/missing/like', { key: owner, method: 'PUT', body: { liked: true } })).status, 404)
  assert.equal((await request('/guestbook/missing/report', { key: stranger, method: 'POST', body: { reason: 'spam' } })).status, 429)
})
