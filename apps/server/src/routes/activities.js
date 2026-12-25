import { Router } from 'express'
import { randomBytes, createHash } from 'node:crypto'
import { requirePermission } from '../middleware/permissions.js'

const dayFormatter = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Shanghai' })
const today = () => dayFormatter.format(new Date())
const activeOn = (activity, date) => activity.published && (!activity.startDate || activity.startDate <= date) && (!activity.endDate || activity.endDate >= date)

function validDate(value) {
  if (value === '') return true
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false
  const date = new Date(value)
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value
}

export function parseActivity(id, body) {
  const { title, markdown = '', startDate = '', endDate = '', published, kind = 'checkin', rewards = [] } = body || {}
  if (!/^[a-z0-9-]{1,64}$/.test(id) || typeof published !== 'boolean') throw new Error('活动参数不正确')
  if (!['general', 'checkin'].includes(kind)) throw new Error('请选择有效的活动类型')
  if (typeof title !== 'string' || !title.trim() || title.length > 160) throw new Error('活动名称须为 1 至 160 字')
  if (typeof markdown !== 'string' || markdown.length > 50000) throw new Error('活动说明最多 50000 字')
  if (!validDate(startDate) || !validDate(endDate) || (endDate && startDate > endDate)) throw new Error('请检查活动起止日期')
  const activity = { id, title: title.trim(), markdown, startDate, endDate, published, kind }
  if (kind === 'general') return { ...activity, rewards: [] }
  if (!Array.isArray(rewards) || rewards.length > 100) throw new Error('奖励档位最多 100 个')
  const seen = new Set()
  const tiers = rewards.map((item) => {
    const { days, reward } = item || {}
    if (!Number.isInteger(days) || days < 1 || days > 36500 || seen.has(days)) throw new Error('奖励天数须为不重复的正整数，最多 36500 天')
    if (typeof reward !== 'string' || !reward.trim() || reward.length > 200) throw new Error('请填写 1 至 200 字的奖励名称')
    seen.add(days)
    return { days, reward: reward.trim() }
  })
  return { ...activity, rewards: tiers.sort((a, b) => a.days - b.days) }
}

// 仅浏览器持有随机凭据，活动之间的参与编号互相独立。
function readVisitor(request) {
  return request.headers.cookie?.match(/(?:^|;\s*)critty_visitor=([a-f0-9]{64})(?:;|$)/)?.[1]
}

function visitorCookie(request, response) {
  const token = readVisitor(request)
  if (token) return token
  const created = randomBytes(32).toString('hex')
  response.cookie('critty_visitor', created, { httpOnly: true, sameSite: 'lax', secure: request.secure || process.env.WEB_ORIGIN?.startsWith('https://'), path: '/api/activities', maxAge: 365 * 86400000 })
  return created
}

const visitorId = (token, id) => createHash('sha256').update(token + ':' + id).digest('hex')
function publicView(activity, date, progress) {
  const days = Number(progress?.days || 0)
  return { ...activity, active: activeOn(activity, date), days, checkedToday: Boolean(Number(progress?.checkedToday)), code: days ? progress.visitor.slice(0, 16) : '' }
}

export function createActivitiesRouter({ store, audit }) {
  const router = Router()
  router.use(['/activities', '/admin/activities'], (_req, res, next) => { res.set('Cache-Control', 'private, no-store'); next() })
  router.get('/activities', async (req, res) => {
    const date = today()
    const list = (await store.list()).filter((item) => item.published)
    const checkins = list.filter((item) => item.kind !== 'general')
    const token = checkins.length && visitorCookie(req, res)
    const progress = await store.progress(date, checkins.map(({ id }) => visitorId(token, id)))
    res.json({ activities: list.map((item) => publicView(item, date, progress.find((row) => row.activity_id === item.id))) })
  })
  router.post('/activities/:id/checkin', async (req, res) => {
    const token = readVisitor(req)
    if (!token) return res.status(400).json({ message: '请启用 Cookie 后刷新活动页再签到。' })
    const date = today()
    const visitor = visitorId(token, req.params.id)
    const item = await store.checkIn(req.params.id, visitor, date, (activity) => activity.kind !== 'general' && activeOn(activity, date))
    if (!item) return res.status(409).json({ message: '当前活动暂不可签到。' })
    const [progress] = await store.progress(date, [visitor])
    res.json({ activity: publicView(item, date, progress) })
  })
  const manage = requirePermission('user.manage', 'text.write')
  async function withParticipants(items) {
    const progress = await store.progress(today())
    return items.map((activity) => ({ ...activity, participants: progress.filter((row) => row.activity_id === activity.id)
      .map(({ visitor, days }) => ({ code: visitor.slice(0, 16), days: Number(days) })) }))
  }
  router.get('/admin/activities', manage, async (_req, res) => {
    res.json({ activities: await withParticipants(await store.list()) })
  })
  router.put('/admin/activities/:id', manage, async (req, res) => {
    let activity
    try { activity = parseActivity(req.params.id, req.body) }
    catch (error) { return res.status(400).json({ message: error.message }) }
    if (!await store.save(activity)) return res.status(409).json({ message: '活动已删除，请刷新列表。' })
    await audit({ actor: req.actor.username, action: 'activity.save', target: 'activity', targetId: activity.id })
    const [saved] = await withParticipants([activity])
    res.json({ activity: saved })
  })
  router.delete('/admin/activities/:id', manage, async (req, res) => {
    if (!/^[a-z0-9-]{1,64}$/.test(req.params.id)) return res.status(400).json({ message: '活动编号不正确' })
    if (await store.remove(req.params.id)) {
      await audit({ actor: req.actor.username, action: 'activity.delete', target: 'activity', targetId: req.params.id })
    }
    res.status(204).end()
  })
  return router
}
