import test from 'node:test'
import assert from 'node:assert/strict'
import { once } from 'node:events'
import express from 'express'
import { createActivitiesRouter, parseActivity } from './activities.js'

test('旧活动沿用签到规则，普通活动清除奖励档位', () => {
  const draft = { title: '活动', published: true, rewards: [{ days: 15, reward: '周边' }] }
  assert.equal(parseActivity('id', draft).kind, 'checkin')
  assert.deepEqual(parseActivity('id', { ...draft, kind: 'general' }).rewards, [])
  assert.throws(() => parseActivity('id', { ...draft, kind: 'unknown' }), /活动类型/)
})

test('编辑者能发布和删除普通活动，普通活动不可签到，旧页面保存不能恢复已删除活动', async (t) => {
  let item
  const actions = []
  const store = {
    list: async () => item && !item.deletedAt ? [item] : [],
    progress: async () => [],
    save: async (activity) => {
      if (item?.deletedAt) return false
      item = activity
      return true
    },
    remove: async (id) => {
      if (item.id !== id || item.deletedAt) return false
      item.deletedAt = new Date().toISOString()
      return true
    },
    checkIn: async (_id, _visitor, _date, allowed) => allowed(item) ? item : null,
  }
  const app = express()
  app.use(express.json())
  app.use((req, _res, next) => {
    req.actor = { username: 'test', role: 'editor', permissions: [req.headers['x-permission']] }
    next()
  })
  app.use(createActivitiesRouter({ store, audit: async ({ action }) => actions.push(action) }))
  const server = app.listen(0, '127.0.0.1')
  await once(server, 'listening')
  t.after(() => new Promise((resolve) => server.close(resolve)))
  const base = `http://127.0.0.1:${server.address().port}`
  const request = (method, permission = 'text.write') => fetch(`${base}/admin/activities/test`, {
    method,
    headers: { 'x-permission': permission, 'Content-Type': 'application/json' },
    body: method === 'PUT' ? JSON.stringify({ title: '活动', kind: 'general', published: true }) : undefined,
  })
  const list = async () => (await (await fetch(`${base}/activities`)).json()).activities
  assert.equal((await request('PUT', 'text.read')).status, 403)
  assert.equal((await request('PUT')).status, 200)
  assert.equal((await list())[0].kind, 'general')
  const result = await fetch(`${base}/activities/test/checkin`, {
    method: 'POST', headers: { Cookie: `critty_visitor=${'a'.repeat(64)}` },
  })
  assert.equal(result.status, 409)
  assert.equal((await request('DELETE', 'text.read')).status, 403)
  assert.equal((await request('DELETE')).status, 204)
  assert.equal((await request('DELETE')).status, 204)
  assert.equal((await request('PUT')).status, 409)
  assert.deepEqual(await list(), [])
  assert.deepEqual(actions, ['activity.save', 'activity.delete'])
})
