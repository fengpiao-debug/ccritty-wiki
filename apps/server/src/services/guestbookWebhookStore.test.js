import test from 'node:test'
import assert from 'node:assert/strict'
import { pool } from '../store.js'
import { guestbookStore } from './guestbookStore.js'
import { createGuestbookWebhookStore } from './guestbookWebhookStore.js'

test('message and notification outbox commit together; queue errors roll back the message', async () => {
  const original = pool.getConnection
  const calls = []
  let fail = false
  const connection = {
    beginTransaction: async () => calls.push('begin'), commit: async () => calls.push('commit'), rollback: async () => calls.push('rollback'), release: () => calls.push('release'),
    query: async (sql, args) => { calls.push({ sql, args }); if (fail && sql.includes('guestbook_webhook_jobs')) throw new Error('queue database failure'); return [{ affectedRows: 1 }] },
  }
  pool.getConnection = async () => connection
  try {
    await guestbookStore.create({ id: 'id', owner: 'owner', nickname: '访客', markdown: '你好', createdAt: 'date', ip: 'ip' }, [])
    const queue = calls.find(call => call.sql?.includes('guestbook_webhook_jobs'))
    assert.match(queue.sql, /enabled = 1/)
    assert.match(queue.sql, /UTC_TIMESTAMP/)
    assert.equal(queue.args[0], 'id')
    assert(calls.indexOf(queue) < calls.indexOf('commit'))
    calls.length = 0; fail = true
    await assert.rejects(guestbookStore.create({ id: 'id' }, []), /database failure/)
    assert(calls.includes('rollback'))
    assert(!calls.includes('commit'))
  } finally { pool.getConnection = original }
})

test('saving preserves omitted credentials, increments the version and cancels stale pending jobs', async () => {
  const calls = []
  const previous = { url: 'https://example.com/hook', secret: 'hidden', version: 4 }
  const connection = { beginTransaction: async () => {}, commit: async () => {}, rollback: async () => {}, release: () => {}, query: async (sql, args) => { calls.push({ sql, args }); return sql.startsWith('SELECT') ? [[previous]] : [{ affectedRows: 1 }] } }
  const store = createGuestbookWebhookStore({ getConnection: async () => connection })
  const saved = await store.save({ enabled: false, provider: 'generic' })
  assert.equal(saved.url, previous.url)
  assert.equal(saved.secret, previous.secret)
  assert.equal(saved.version, 5)
  assert(calls.some(call => call.sql.includes("status = 'cancelled'") && call.args[0] === 5))
  const cleared = await store.save({ enabled: false, provider: 'generic', url: '', secret: '' })
  assert.equal(cleared.url, '')
  assert.equal(cleared.secret, '')
})

test('failed deliveries retry twice, then stop, with lease fencing and redacted status', async () => {
  const calls = []
  const store = createGuestbookWebhookStore({ query: async (sql, args) => { calls.push({ sql, args }); return [{ affectedRows: 1 }] } })
  for (const attempts of [0, 1, 2]) await store.finish({ attempts, version: 1, token: 'lease', messageId: 'id' }, 'Webhook 请求超时')
  const jobs = calls.filter(call => call.sql.includes('UPDATE guestbook_webhook_jobs'))
  assert.deepEqual(jobs.map(call => call.args[0]), ['pending', 'pending', 'failed'])
  assert.deepEqual(jobs.map(call => call.args[3]), [60, 300, 300])
  assert(jobs.every(call => call.sql.includes("lease_token = ? AND status = 'pending'")))
  await store.finish({ attempts: 0, version: 1, token: 'lease', messageId: 'id' }, '')
  assert.equal(calls.at(-2).args[0], 'sent')
})
