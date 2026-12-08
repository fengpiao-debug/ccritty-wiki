import { createHmac, randomUUID } from 'node:crypto'
import { lookup } from 'node:dns/promises'
import { BlockList, isIP } from 'node:net'
import { request as httpsRequest } from 'node:https'

const excluded = new BlockList()
for (const [address, prefix] of [
  ['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10], ['127.0.0.0', 8], ['169.254.0.0', 16],
  ['172.16.0.0', 12], ['192.0.0.0', 24], ['192.0.2.0', 24], ['192.168.0.0', 16], ['192.88.99.0', 24],
  ['198.18.0.0', 15], ['198.51.100.0', 24], ['203.0.113.0', 24], ['224.0.0.0', 4], ['240.0.0.0', 4],
]) excluded.addSubnet(address, prefix, 'ipv4')
for (const [address, prefix] of [['2001::', 23], ['2001:db8::', 32], ['2002::', 16], ['3fff::', 20]]) excluded.addSubnet(address, prefix, 'ipv6')
const globalIPv6 = new BlockList()
globalIPv6.addSubnet('2000::', 3, 'ipv6')

export function isPublicWebhookAddress(address) {
  const family = isIP(address)
  return family === 4 ? !excluded.check(address, 'ipv4') : family === 6 && globalIPv6.check(address, 'ipv6') && !excluded.check(address, 'ipv6')
}

export function webhookTarget(value) {
  let target
  try { target = new URL(value) } catch { throw new Error('请填写有效的 HTTPS Webhook 地址') }
  const hostname = target.hostname.replace(/^\[|\]$/g, '')
  if (target.protocol !== 'https:' || target.username || target.password || target.hash || (target.port && target.port !== '443')) {
    throw new Error('Webhook 仅支持 HTTPS 443 端口，地址不可包含用户名、密码或片段')
  }
  if (hostname.replace(/\.$/, '').toLowerCase() === 'localhost' || (isIP(hostname) && !isPublicWebhookAddress(hostname))) {
    throw new Error('Webhook 必须使用公网地址，不允许访问内网或本机')
  }
  return target
}

export function validateWebhookSettings(input) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) return '通知设置格式错误'
  if (Object.keys(input).some(key => !['enabled', 'provider', 'url', 'secret'].includes(key))) return '包含未知的通知设置字段'
  if (typeof input.enabled !== 'boolean' || !['generic', 'feishu', 'wecom'].includes(input.provider)) return '请选择有效的通知类型与启用状态'
  for (const key of ['url', 'secret']) {
    if (input[key] !== undefined && (typeof input[key] !== 'string' || input[key].length > (key === 'url' ? 2048 : 256))) return 'Webhook 地址或签名密钥格式错误'
  }
  if (input.url?.trim()) {
    try { webhookTarget(input.url.trim()) } catch (error) { return error.message }
  }
  return null
}

export function publicWebhookSettings(settings) {
  return {
    enabled: Boolean(settings.enabled), provider: settings.provider,
    configured: Boolean(settings.url), destination: settings.url ? new URL(settings.url).hostname : '',
    hasSecret: Boolean(settings.secret), lastStatus: settings.lastStatus || '',
    lastAttemptAt: settings.lastAttemptAt || null, lastError: settings.lastError || '',
  }
}

export function guestbookWebhookEvent(message, webOrigin, test = false) {
  let adminUrl = ''
  try {
    const origin = new URL(webOrigin)
    if (['https:', 'http:'].includes(origin.protocol) && !origin.username && !origin.password) adminUrl = new URL('/admin/guestbook', origin.origin).href
  } catch {}
  return {
    id: message.eventId || randomUUID(), type: test ? 'guestbook.test' : 'guestbook.created',
    createdAt: message.createdAt,
    message: { id: message.id, nickname: message.nickname, excerpt: Array.from(message.markdown || '').slice(0, 400).join(''), attachmentCount: Number(message.attachmentCount || 0), status: 'pending' },
    adminUrl,
  }
}

export function webhookRequest(settings, event, now = Date.now()) {
  const timestamp = String(Math.floor(now / 1000))
  const text = [event.type === 'guestbook.test' ? '留言通知测试' : '收到新留言（待审核）',
    `昵称：${event.message.nickname}`, `时间：${event.createdAt}`,
    event.message.excerpt || '（仅图片或表情）', `附件：${event.message.attachmentCount} 张`,
    event.adminUrl ? `审核：${event.adminUrl}` : '',
  ].filter(Boolean).join('\n')
  let payload = event
  if (settings.provider === 'wecom') payload = { msgtype: 'text', text: { content: text } }
  if (settings.provider === 'feishu') {
    payload = { msg_type: 'text', content: { text } }
    if (settings.secret) Object.assign(payload, { timestamp, sign: createHmac('sha256', `${timestamp}\n${settings.secret}`).update('').digest('base64') })
  }
  const body = JSON.stringify(payload)
  const headers = { 'Content-Type': 'application/json; charset=utf-8', 'Content-Length': Buffer.byteLength(body), 'User-Agent': 'Artist-Wiki-Guestbook/1.0', 'X-Guestbook-Event-Id': event.id }
  if (settings.provider === 'generic' && settings.secret) {
    headers['X-Guestbook-Timestamp'] = timestamp
    headers['X-Guestbook-Signature'] = `sha256=${createHmac('sha256', settings.secret).update(`${timestamp}.${body}`).digest('hex')}`
  }
  return { body, headers }
}

export async function deliverGuestbookWebhook(settings, event, { resolve = lookup, request = httpsRequest, timeout = 5000 } = {}) {
  const target = webhookTarget(settings.url)
  const hostname = target.hostname.replace(/^\[|\]$/g, '')
  let timer
  let addresses
  try {
    addresses = isIP(hostname) ? [{ address: hostname, family: isIP(hostname) }] : await Promise.race([
      resolve(hostname, { all: true, verbatim: true }),
      new Promise((_, reject) => { timer = setTimeout(() => reject(new Error('DNS_TIMEOUT')), timeout); timer.unref?.() }),
    ])
  } catch { throw new Error('Webhook 域名解析失败或超时') }
  finally { clearTimeout(timer) }
  if (!addresses.length || addresses.some(item => !isPublicWebhookAddress(item.address))) throw new Error('Webhook 必须解析到公网地址')
  const { body, headers } = webhookRequest(settings, event)
  return new Promise((resolveDelivery, rejectDelivery) => {
    const pinned = addresses[0]
    const controller = new AbortController()
    const deadline = setTimeout(() => controller.abort(), timeout)
    let settled = false
    function finish(error) {
      if (settled) return
      settled = true
      clearTimeout(deadline)
      if (error) rejectDelivery(error)
      else resolveDelivery()
    }
    let outgoing
    try {
      outgoing = request(target, {
        method: 'POST', headers, signal: controller.signal, agent: false,
        lookup(_hostname, options, callback) {
          if (options?.all) callback(null, [pinned])
          else callback(null, pinned.address, pinned.family)
        },
      }, response => {
        const chunks = []
        let size = 0
        response.on('data', chunk => {
          size += chunk.length
          if (size > 65536) { finish(new Error('Webhook 响应过大')); response.destroy(); return }
          chunks.push(chunk)
        })
        response.on('error', () => finish(new Error('Webhook 响应读取失败')))
        response.on('aborted', () => finish(new Error('Webhook 响应中断')))
        response.on('end', () => {
          if (response.statusCode < 200 || response.statusCode >= 300) return finish(new Error(`Webhook 返回 HTTP ${response.statusCode}`))
          if (settings.provider !== 'generic') {
            let result
            try { result = JSON.parse(Buffer.concat(chunks).toString('utf8')) } catch { return finish(new Error('机器人返回了无效响应')) }
            if (!result || typeof result !== 'object') return finish(new Error('机器人返回了无效响应'))
            const code = settings.provider === 'wecom' ? result.errcode : result.code ?? result.StatusCode
            if (code !== 0) return finish(new Error('机器人拒绝通知，请检查地址、关键词或签名配置'))
          }
          finish()
        })
      })
      outgoing.on('error', () => finish(new Error(controller.signal.aborted ? 'Webhook 请求超时' : 'Webhook 连接失败')))
      outgoing.end(body)
    } catch { finish(new Error('Webhook 连接失败')); outgoing?.destroy() }
  })
}

export function createGuestbookWebhookWorker({ store, webOrigin, deliver = deliverGuestbookWebhook, logger = console }) {
  let busy = false
  return async function tick() {
    if (busy) return
    busy = true
    try {
      const job = await store.claim()
      if (!job) return
      const settings = await store.read()
      if (!settings.enabled || settings.version !== job.version || !job.message) { await store.cancel(job); return }
      try {
        await deliver(settings, guestbookWebhookEvent({ ...job.message, eventId: job.eventId }, webOrigin))
        await store.finish(job, '')
      } catch (error) { await store.finish(job, error.message) }
    } catch { logger.error('[artist-wiki] guestbook webhook queue processing failed') }
    finally { busy = false }
  }
}
