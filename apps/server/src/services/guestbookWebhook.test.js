import test from 'node:test'
import assert from 'node:assert/strict'
import { createHmac } from 'node:crypto'
import { EventEmitter } from 'node:events'
import { Readable } from 'node:stream'
import { createGuestbookWebhookWorker, deliverGuestbookWebhook, guestbookWebhookEvent, isPublicWebhookAddress, publicWebhookSettings, validateWebhookSettings, webhookRequest, webhookTarget } from './guestbookWebhook.js'

const settings = { enabled: true, provider: 'generic', url: 'https://notify.example/hook?token=private', secret: 'secret', version: 1 }
const message = { id: 'message-1', eventId: 'event-1', nickname: '测试访客', markdown: '你好'.repeat(300), createdAt: '2026-12-08T12:00:00Z', attachmentCount: 2, ip: 'private', owner: 'private' }
const event = guestbookWebhookEvent(message, 'https://example.com')

test('rejects local, reserved, metadata, mapped and non-HTTPS destinations', () => {
  for (const address of ['127.0.0.1', '10.1.1.1', '100.64.0.1', '169.254.169.254', '172.20.0.1', '192.168.1.1', '0.0.0.0', '198.18.0.1', '224.0.0.1', '::1', '::ffff:127.0.0.1', 'fc00::1', 'fe80::1', '2002:7f00:1::', '2001:db8::1']) assert.equal(isPublicWebhookAddress(address), false, address)
  for (const address of ['8.8.8.8', '1.1.1.1', '2606:4700:4700::1111']) assert.equal(isPublicWebhookAddress(address), true)
  for (const url of ['http://example.com', 'https://localhost', 'https://127.0.0.1', 'https://user:pass@example.com', 'https://example.com:8443', 'https://example.com/#secret']) assert.throws(() => webhookTarget(url))
})

test('validates settings and never returns secrets or full webhook URLs', () => {
  assert.equal(validateWebhookSettings({ enabled: true, provider: 'generic', url: settings.url }), null)
  assert.match(validateWebhookSettings({ enabled: true, provider: 'unknown' }), /类型/)
  assert.match(validateWebhookSettings({ enabled: true, provider: 'generic', arbitrary: 1 }), /未知/)
  assert.match(validateWebhookSettings({ enabled: true, provider: 'generic', secret: 123 }), /格式/)
  const output = publicWebhookSettings(settings)
  assert.equal(output.destination, 'notify.example')
  assert.equal(output.hasSecret, true)
  assert.equal(JSON.stringify(output).includes('private'), false)
  assert.equal(Object.hasOwn(output, 'secret'), false)
})

test('builds minimal events with stable IDs, excerpts, no client identity and signed payloads', () => {
  assert.equal(event.id, 'event-1')
  assert.equal(event.message.excerpt.length, 400)
  assert.equal(event.adminUrl, 'https://example.com/admin/guestbook')
  assert(!JSON.stringify(event).includes('private'))
  const generic = webhookRequest(settings, event, 100000)
  assert.equal(generic.headers['X-Guestbook-Timestamp'], '100')
  assert.equal(generic.headers['X-Guestbook-Signature'], `sha256=${createHmac('sha256', 'secret').update(`100.${generic.body}`).digest('hex')}`)
  const feishu = JSON.parse(webhookRequest({ ...settings, provider: 'feishu' }, event, 100000).body)
  assert.equal(feishu.msg_type, 'text')
  assert.equal(feishu.sign, createHmac('sha256', '100\nsecret').update('').digest('base64'))
  const wecom = JSON.parse(webhookRequest({ ...settings, provider: 'wecom' }, event).body)
  assert.equal(wecom.msgtype, 'text')
  assert.match(wecom.text.content, /待审核/)
  assert.equal(guestbookWebhookEvent(message, '', true).type, 'guestbook.test')
})

function transport(statusCode, body) {
  const calls = []
  return { calls, resolve: async () => [{ address: '8.8.8.8', family: 4 }], request(url, options, callback) {
    const outgoing = new EventEmitter()
    outgoing.destroy = () => {}
    outgoing.end = payload => {
      calls.push({ url, options, payload })
      queueMicrotask(() => { const response = Readable.from([Buffer.from(body)]); response.statusCode = statusCode; callback(response) })
    }
    return outgoing
  } }
}

test('pins validated DNS to the actual request, rejects mixed DNS and follows no redirects', async () => {
  const client = transport(204, '')
  await deliverGuestbookWebhook(settings, event, client)
  assert.equal(client.calls.length, 1)
  assert.equal(client.calls[0].options.agent, false)
  client.calls[0].options.lookup('notify.example', { all: true }, (error, addresses) => { assert.equal(error, null); assert.deepEqual(addresses, [{ address: '8.8.8.8', family: 4 }]) })
  await assert.rejects(deliverGuestbookWebhook(settings, event, { ...client, resolve: async () => [{ address: '8.8.8.8', family: 4 }, { address: '127.0.0.1', family: 4 }] }), /公网/)
  assert.equal(client.calls.length, 1)
  await assert.rejects(deliverGuestbookWebhook(settings, event, transport(302, '')), /HTTP 302/)
  await assert.rejects(deliverGuestbookWebhook(settings, event, transport(500, 'secret response')), /HTTP 500/)
  await assert.rejects(deliverGuestbookWebhook(settings, event, transport(200, 'x'.repeat(65537))), /响应过大/)
})

test('checks robot application errors as well as HTTP status', async () => {
  await deliverGuestbookWebhook({ ...settings, provider: 'wecom' }, event, transport(200, '{"errcode":0}'))
  await deliverGuestbookWebhook({ ...settings, provider: 'feishu' }, event, transport(200, '{"code":0}'))
  for (const body of ['null', 'not json', '{"code":19021}', '{}']) await assert.rejects(deliverGuestbookWebhook({ ...settings, provider: 'feishu' }, event, transport(200, body)), /无效响应|拒绝/)
})

test('bounds network timeouts without reporting credential-bearing connection errors', async () => {
  const request = (_url, options) => {
    const outgoing = new EventEmitter()
    outgoing.end = () => options.signal.addEventListener('abort', () => outgoing.emit('error', new Error(settings.url)), { once: true })
    return outgoing
  }
  await assert.rejects(deliverGuestbookWebhook(settings, event, { resolve: async () => [{ address: '8.8.8.8', family: 4 }], request, timeout: 10 }), /请求超时/)
})

test('worker cancels obsolete jobs, retries failures and prevents overlapping runs', async () => {
  const job = { eventId: 'event-1', version: 1, message }
  let deliveries = 0
  const results = []
  const store = { claim: async () => job, read: async () => settings, cancel: async () => results.push('cancel'), finish: async (_job, error) => results.push(error) }
  const worker = createGuestbookWebhookWorker({ store, webOrigin: 'https://example.com', deliver: async () => { deliveries++; throw new Error('Webhook 请求超时') } })
  await Promise.all([worker(), worker()])
  assert.equal(deliveries, 1)
  assert.deepEqual(results, ['Webhook 请求超时'])
  store.read = async () => ({ ...settings, version: 2 })
  await worker()
  assert.equal(results.at(-1), 'cancel')
  store.read = async () => ({ ...settings, enabled: false })
  await worker()
  assert.equal(deliveries, 1)
})
