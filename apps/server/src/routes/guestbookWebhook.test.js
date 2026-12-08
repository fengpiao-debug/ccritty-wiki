import test from 'node:test'
import assert from 'node:assert/strict'
import express from 'express'
import { createGuestbookWebhookRouter } from './guestbookWebhook.js'

async function setup(context, deliver = async () => {}) {
  let settings = { enabled: false, provider: 'generic', url: 'https://example.com/hook?token=private', secret: 'private', version: 1 }
  const audit = []
  const store = {
    read: async () => settings,
    save: async input => { settings = { ...settings, ...input, version: settings.version + 1 }; return settings },
    recordTest: async (_settings, error) => { settings.lastStatus = error ? 'test_failed' : 'test_sent' },
  }
  const app = express()
  app.use(express.json())
  app.use((request, response, next) => {
    if (!request.get('x-role')) return response.status(401).json({ message: '请先登录' })
    request.actor = { username: 'tester', role: request.get('x-role'), permissions: [] }
    next()
  })
  app.use('/api', createGuestbookWebhookRouter({ store, deliver, webOrigin: 'https://example.com', audit: async entry => audit.push(entry) }))
  const server = app.listen(0, '127.0.0.1')
  await new Promise(resolve => server.once('listening', resolve))
  context.after(() => new Promise(resolve => { server.close(resolve); server.closeAllConnections() }))
  const base = `http://127.0.0.1:${server.address().port}/api/admin/guestbook-webhook`
  const request = (method = 'GET', body, role = 'admin', suffix = '') => fetch(base + suffix, {
    method, headers: { 'Content-Type': 'application/json', ...(role ? { 'x-role': role } : {}) }, ...(body ? { body: JSON.stringify(body) } : {}),
  })
  return { request, audit, settings: () => settings }
}

test('only administrators can read, configure or test notifications; reads and audits omit secrets', async context => {
  const { request, audit } = await setup(context)
  for (const [method, suffix] of [['GET', ''], ['PUT', ''], ['POST', '/test']]) {
    assert.equal((await request(method, undefined, null, suffix)).status, 401)
    assert.equal((await request(method, undefined, 'editor', suffix)).status, 403)
  }
  const read = await request()
  assert.equal(read.headers.get('cache-control'), 'no-store')
  assert(!(await read.text()).includes('private'))
  const result = await request('PUT', { enabled: true, provider: 'generic' })
  assert.equal(result.status, 200)
  assert(!(await result.text()).includes('private'))
  assert(!JSON.stringify(audit).includes('private'))
})

test('validates configuration, can disable and clear it, and does not send on save', async context => {
  let sends = 0
  const { request, settings } = await setup(context, async () => { sends++ })
  assert.equal((await request('PUT', { enabled: true, provider: 'generic', url: 'http://example.com' })).status, 400)
  assert.equal((await request('PUT', { enabled: true, provider: 'generic', url: '' })).status, 400)
  assert.equal((await request('PUT', { enabled: false, provider: 'generic', url: '', secret: '' })).status, 200)
  assert.equal(settings().url, '')
  assert.equal((await request('POST', undefined, 'admin', '/test')).status, 400)
  assert.equal(sends, 0)
})

test('test notifications use saved configuration, carry a test event and are throttled', async context => {
  const delivered = []
  const { request } = await setup(context, async (settings, event) => delivered.push({ settings, event }))
  const result = await request('POST', undefined, 'admin', '/test')
  assert.equal(result.status, 200)
  assert.equal(delivered[0].event.type, 'guestbook.test')
  assert.equal(delivered[0].settings.secret, 'private')
  assert(!(await result.text()).includes('private'))
  assert.equal((await request('POST', undefined, 'admin', '/test')).status, 429)
})

test('reports failed test deliveries without marking them as successful', async context => {
  const { request, settings } = await setup(context, async () => { throw new Error('Webhook 请求超时') })
  const result = await request('POST', undefined, 'admin', '/test')
  assert.equal(result.status, 502)
  assert.equal((await result.json()).message, 'Webhook 请求超时')
  assert.equal(settings().lastStatus, 'test_failed')
})
