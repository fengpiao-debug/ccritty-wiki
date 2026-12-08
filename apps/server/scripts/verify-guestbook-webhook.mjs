import assert from 'node:assert/strict'
import crypto from 'node:crypto'
import mysql from 'mysql2/promise'

const database = `guestbook_webhook_check_${crypto.randomBytes(8).toString('hex')}`
process.env.MYSQL_DATABASE = database
const { initStore, closeStore, pool } = await import('../src/store.js')
const { guestbookStore, initGuestbook } = await import('../src/services/guestbookStore.js')
const { createGuestbookWebhookStore } = await import('../src/services/guestbookWebhookStore.js')
const { createGuestbookWebhookWorker } = await import('../src/services/guestbookWebhook.js')
const store = createGuestbookWebhookStore(pool)
let created = false
async function submit() {
  const id = crypto.randomUUID()
  await guestbookStore.create({ id, owner: 'a'.repeat(64), ip: '127.0.0.1', nickname: '本地验证', markdown: '新留言', createdAt: new Date().toISOString() }, [])
  return id
}
try {
  await initStore(); created = true
  await initGuestbook(); await initGuestbook()
  assert.equal((await store.read()).enabled, false)
  await submit()
  assert.equal(await store.claim(), null)
  await store.save({ enabled: true, provider: 'generic', url: 'https://example.com/hook', secret: 'test-only' })
  const messageId = await submit()
  const claims = await Promise.all([store.claim(), createGuestbookWebhookStore(pool).claim()])
  assert.equal(claims.filter(Boolean).length, 1)
  const job = claims.find(Boolean)
  assert.equal(job.messageId, messageId)
  assert.equal(job.message.markdown, '新留言')
  await pool.query('UPDATE guestbook_webhook_jobs SET lease_until = DATE_SUB(UTC_TIMESTAMP(3), INTERVAL 1 SECOND) WHERE message_id = ?', [messageId])
  const resumed = await createGuestbookWebhookStore(pool).claim()
  assert.equal(resumed.eventId, job.eventId)
  assert.notEqual(resumed.token, job.token)
  await store.finish(job, '')
  assert.equal((await pool.query('SELECT status FROM guestbook_webhook_jobs WHERE message_id = ?', [messageId]))[0][0].status, 'pending')
  await store.finish(resumed, 'Webhook 请求超时')
  assert.equal(await store.claim(), null)
  for (const expected of [2, 3]) {
    await pool.query('UPDATE guestbook_webhook_jobs SET next_attempt_at = UTC_TIMESTAMP(3) WHERE message_id = ?', [messageId])
    const retry = await store.claim()
    assert.equal(retry.eventId, job.eventId)
    await store.finish(retry, 'Webhook 请求超时')
    const [[stored]] = await pool.query('SELECT status, attempts FROM guestbook_webhook_jobs WHERE message_id = ?', [messageId])
    assert.equal(stored.attempts, expected)
    assert.equal(stored.status, expected === 3 ? 'failed' : 'pending')
  }
  const beforeChange = await submit()
  await store.save({ enabled: true, provider: 'generic' })
  assert.equal((await pool.query('SELECT status FROM guestbook_webhook_jobs WHERE message_id = ?', [beforeChange]))[0][0].status, 'cancelled')
  const successful = await submit()
  const delivered = []
  const worker = createGuestbookWebhookWorker({ store, webOrigin: 'https://example.com', deliver: async (_settings, event) => delivered.push(event) })
  await worker()
  assert.equal(delivered[0].message.id, successful)
  assert.equal((await store.read()).lastStatus, 'sent')
  const removed = await submit()
  await guestbookStore.remove(removed)
  await worker()
  assert.equal(delivered.length, 1)
  assert.equal((await pool.query('SELECT status FROM guestbook_webhook_jobs WHERE message_id = ?', [removed]))[0][0].status, 'cancelled')
  await store.save({ enabled: false, provider: 'generic', url: '', secret: '' })
  await submit()
  assert.equal(await store.claim(), null)
  await store.cleanup()
  console.log('PASS: isolated MySQL schema, opt-in queue, atomic insert, concurrent leases, restart recovery, fenced completion, retries, cancellation, delivery and deletion; no external notifications sent')
} finally {
  await closeStore()
  if (created) {
    const connection = await mysql.createConnection({ host: process.env.MYSQL_HOST || '127.0.0.1', port: Number(process.env.MYSQL_PORT || 3306), user: process.env.MYSQL_USER || 'root', password: process.env.MYSQL_PASSWORD || 'root' })
    try {
      if (!/^guestbook_webhook_check_[a-f0-9]{16}$/.test(database)) throw new Error('Unexpected test database')
      await connection.query(`DROP DATABASE IF EXISTS \`${database}\``)
      console.log('Temporary webhook test database removed')
    } finally { await connection.end() }
  }
}
