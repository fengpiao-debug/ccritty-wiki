import { Router } from 'express'
import { requirePermission } from '../middleware/permissions.js'
import { deliverGuestbookWebhook, guestbookWebhookEvent, publicWebhookSettings, validateWebhookSettings } from '../services/guestbookWebhook.js'

export function createGuestbookWebhookRouter({ store, audit, webOrigin, deliver = deliverGuestbookWebhook, now = Date.now }) {
  const router = Router()
  let nextTestAt = 0
  let testing = false
  router.use('/admin/guestbook-webhook', requirePermission('user.manage'), (_request, response, next) => { response.set('Cache-Control', 'no-store'); next() })
  router.get('/admin/guestbook-webhook', async (_request, response) => response.json({ settings: publicWebhookSettings(await store.read()) }))
  router.put('/admin/guestbook-webhook', async (request, response) => {
    const invalid = validateWebhookSettings(request.body)
    if (invalid) return response.status(400).json({ message: invalid })
    const previous = await store.read()
    if (request.body.enabled && !(request.body.url === undefined ? previous.url : request.body.url.trim())) {
      return response.status(400).json({ message: '启用通知前请填写 Webhook 地址' })
    }
    const settings = await store.save(request.body)
    await audit({ actor: request.actor.username, action: 'guestbook.webhook.save', target: 'settings' })
    response.json({ settings: publicWebhookSettings(settings) })
  })
  router.post('/admin/guestbook-webhook/test', async (request, response) => {
    const settings = await store.read()
    if (!settings.url) return response.status(400).json({ message: '请先保存 Webhook 地址' })
    if (testing || now() < nextTestAt) return response.status(429).json({ message: '测试过于频繁，请稍后再试（间隔 30 秒）' })
    testing = true
    nextTestAt = now() + 30000
    let failure = ''
    try {
      await deliver(settings, guestbookWebhookEvent({ id: 'test', nickname: '通知测试', markdown: '这是一条测试通知，不会创建真实留言。', createdAt: new Date(now()).toISOString(), attachmentCount: 0 }, webOrigin, true))
    } catch (error) { failure = error.message }
    finally { testing = false }
    await store.recordTest(settings, failure)
    await audit({ actor: request.actor.username, action: 'guestbook.webhook.test', target: 'settings', metadata: { success: !failure } })
    response.status(failure ? 502 : 200).json({ message: failure || '测试通知已发送，请到接收端确认。', settings: publicWebhookSettings(await store.read()) })
  })
  return router
}
