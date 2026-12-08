import { useEffect, useState } from 'react'
import { apiRequest } from '../../lib/api'

const statusLabels = { sent: '推送成功', retrying: '推送失败，等待自动重试', failed: '推送失败，已达到重试上限', test_sent: '测试通知发送成功', test_failed: '测试通知发送失败' }

export function GuestbookWebhookSettings() {
  const [saved, setSaved] = useState(null)
  const [enabled, setEnabled] = useState(false)
  const [provider, setProvider] = useState('generic')
  const [url, setUrl] = useState('')
  const [secret, setSecret] = useState('')
  const [clearUrl, setClearUrl] = useState(false)
  const [clearSecret, setClearSecret] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [revision, setRevision] = useState(0)
  function accept(settings) {
    setSaved(settings); setEnabled(settings.enabled); setProvider(settings.provider)
    setUrl(''); setSecret(''); setClearUrl(false); setClearSecret(false)
  }
  useEffect(() => {
    const controller = new AbortController()
    setError('')
    apiRequest('/admin/guestbook-webhook', { signal: controller.signal }).then(({ settings }) => {
      if (!controller.signal.aborted) accept(settings)
    }).catch(error => { if (!controller.signal.aborted) setError(error.message) })
    return () => controller.abort()
  }, [revision])
  const dirty = saved && (enabled !== saved.enabled || provider !== saved.provider || url || secret || clearUrl || clearSecret)
  async function save(event) {
    event.preventDefault(); setBusy(true); setError(''); setNotice('')
    try {
      const body = { enabled, provider }
      if (url || clearUrl) body.url = clearUrl ? '' : url.trim()
      if (secret || clearSecret) body.secret = clearSecret ? '' : secret.trim()
      const result = await apiRequest('/admin/guestbook-webhook', { method: 'PUT', body: JSON.stringify(body) })
      accept(result.settings)
      setNotice('留言通知设置已保存，仅对之后的新留言生效。')
    } catch (error) { setError(error.message) } finally { setBusy(false) }
  }
  async function test() {
    setBusy(true); setError(''); setNotice('')
    try {
      const result = await apiRequest('/admin/guestbook-webhook/test', { method: 'POST' })
      accept(result.settings); setNotice(result.message)
    } catch (error) { setError(error.message) } finally { setBusy(false); setRevision(value => value + 1) }
  }
  return <section className="cms-registry" aria-labelledby="guestbook-webhook-heading">
    <div className="cms-section-title"><h2 id="guestbook-webhook-heading">留言通知（Webhook）</h2></div>
    {error && <p className="cms-alert error" role="alert">{error}</p>}
    {notice && <p className="cms-alert success" role="status">{notice}</p>}
    {!saved ? <div className="cms-dialog-body">{error ? <button className="cms-button" onClick={() => setRevision(value => value + 1)}>重新加载通知设置</button> : <p role="status">正在加载通知设置…</p>}</div> : <form onSubmit={save}>
      <fieldset className="cms-dialog-body cms-form-grid" disabled={busy}>
        <p className="full cms-muted">新留言提交成功后推送，无需等待审核。通知包含昵称、前 400 字正文和附件数量，不包含 IP、匿名凭证或附件地址。请仅配置可信的私人接收端，待审核内容也会发送给它。</p>
        <label className="full"><span><input type="checkbox" checked={enabled} onChange={event => setEnabled(event.target.checked)} /> 启用新留言通知</span></label>
        <label>接收端类型<select value={provider} onChange={event => setProvider(event.target.value)}>
          <option value="generic">通用 Webhook（JSON）</option><option value="feishu">飞书自定义机器人</option><option value="wecom">企业微信群机器人</option>
        </select></label>
        <label>Webhook 地址<input type="password" autoComplete="new-password" maxLength={2048} value={url} disabled={clearUrl}
          placeholder={saved.configured ? '已配置；留空保留原地址' : 'https://…'} onChange={event => setUrl(event.target.value)} /></label>
        {saved.configured && <p className="full cms-muted">已配置：{saved.destination}（完整地址已隐藏）</p>}
        {saved.configured && <label className="full"><span><input type="checkbox" checked={clearUrl} onChange={event => { setClearUrl(event.target.checked); if (event.target.checked) setEnabled(false) }} /> 清除已保存的 Webhook 地址</span></label>}
        {provider !== 'wecom' && <label>签名密钥（选填）<input type="password" autoComplete="new-password" maxLength={256} value={secret} disabled={clearSecret}
          placeholder={saved.hasSecret ? '已保存；留空保留原密钥' : provider === 'feishu' ? '机器人的签名校验密钥' : '用于 HMAC-SHA256 签名'} onChange={event => setSecret(event.target.value)} /></label>}
        {saved.hasSecret && <label><span><input type="checkbox" checked={clearSecret} onChange={event => setClearSecret(event.target.checked)} /> 清除已保存的签名密钥</span></label>}
        <p className="full cms-muted">仅支持公网 HTTPS 地址。推送失败会在约 1 分钟、5 分钟后重试，最多 3 次。停用或保存配置会取消尚未发送的旧任务，不补发历史留言。</p>
        {saved.lastStatus && <p className="full">最近结果：{statusLabels[saved.lastStatus] || saved.lastStatus}{saved.lastAttemptAt && ` · ${new Date(saved.lastAttemptAt).toLocaleString('zh-CN')}`}{saved.lastError && ` · ${saved.lastError}`}</p>}
        <div className="full cms-settings-actions">
          <button className="cms-button primary" type="submit">{busy ? '处理中…' : '保存留言通知'}</button>
          <button className="cms-button" type="button" disabled={!saved.configured || Boolean(dirty)} onClick={test}>发送测试通知</button>
          <button className="cms-button" type="button" disabled={Boolean(dirty)} onClick={() => setRevision(value => value + 1)}>刷新推送状态</button>
        </div>
        {dirty && <p className="full cms-muted">请先保存修改，再发送测试通知。</p>}
      </fieldset>
    </form>}
  </section>
}
