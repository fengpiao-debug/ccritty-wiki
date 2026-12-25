import { useEffect, useState } from 'react'
import { Plus, Trash2 } from 'lucide-react'
import { apiRequest } from '../../lib/api'
import { AdminDialog } from './AdminDialog'

function newActivity() {
  return { id: crypto.randomUUID(), title: '', startDate: '', endDate: '', markdown: '', published: false,
    rewards: [{ days: 15, reward: '周边' }, { days: 30, reward: 'To 签' }] }
}

function ActivityEditor({ item, onSaved, onClose }) {
  const [draft, setDraft] = useState(item)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const patch = (changes) => setDraft({ ...draft, ...changes })
  const editReward = (index, change) => patch({ rewards: draft.rewards.map((tier, i) => i === index ? { ...tier, ...change } : tier) })
  async function save(event) {
    event.preventDefault()
    setBusy(true)
    setError('')
    try {
      const { participants, ...payload } = draft
      const result = await apiRequest(`/admin/activities/${draft.id}`, { method: 'PUT', body: JSON.stringify(payload) })
      onSaved(result.activity)
    } catch (err) { setError(err.message); setBusy(false) }
  }
  return <AdminDialog title={item.title ? '编辑官方活动' : '新建官方活动'} busy={busy} onClose={onClose}>
    <form onSubmit={save}>
      <div className="cms-dialog-body"><fieldset disabled={busy} className="cms-form-grid">
        <label className="full">活动名称<input required maxLength={160} value={draft.title} onChange={(e) => patch({ title: e.target.value })} /></label>
        <label>开始日期<input type="date" value={draft.startDate} onChange={(e) => patch({ startDate: e.target.value })} /></label>
        <label>结束日期<input type="date" min={draft.startDate} value={draft.endDate} onChange={(e) => patch({ endDate: e.target.value })} /></label>
        <label className="full">活动说明（Markdown）<textarea rows={4} placeholder="参与规则、奖励领取方式等" value={draft.markdown} onChange={(e) => patch({ markdown: e.target.value })} /></label>
        <div className="full cms-activity-tiers"><h3>累计签到奖励</h3>
          {draft.rewards.map(({ days, reward }, i) => <div key={i}>
            <label>满多少天<input type="number" min="1" max="36500" required value={days} onChange={(e) => editReward(i, { days: e.target.value === '' ? '' : Number(e.target.value) })} /></label>
            <label>奖励名称<input required maxLength={200} value={reward} onChange={(e) => editReward(i, { reward: e.target.value })} /></label>
            <button type="button" className="cms-icon danger" aria-label={`移除第 ${i + 1} 档`} onClick={() => patch({ rewards: draft.rewards.filter((_, index) => i !== index) })}><Trash2 size={16} /></button>
          </div>)}
          <button type="button" className="cms-button" onClick={() => patch({ rewards: [...draft.rewards, { days: '', reward: '' }] })}>添加奖励档位</button>
        </div>
        <label className="full">发布状态<select value={draft.published ? 'public' : 'draft'} onChange={(e) => patch({ published: e.target.value === 'public' })}><option value="draft">草稿 / 下架</option><option value="public">公开发布</option></select></label>
        {error && <p className="full cms-alert error" role="alert">{error}</p>}
      </fieldset></div>
      <footer className="cms-dialog-footer"><button type="button" className="cms-button" disabled={busy} onClick={onClose}>取消</button><button className="cms-button primary" disabled={busy}>保存活动</button></footer>
    </form>
  </AdminDialog>
}

export function OfficialActivities() {
  const [items, setItems] = useState(null)
  const [editing, setEditing] = useState(null)
  const [error, setError] = useState('')
  useEffect(() => {
    apiRequest('/admin/activities').then(({ activities }) => setItems(activities)).catch((err) => setError(err.message))
  }, [])
  return <>
    <div className="cms-page-heading"><div><h1>官方活动</h1><p>系统管理 / 签到与奖励</p></div>
      <button className="cms-button primary" disabled={!items} onClick={() => setEditing(newActivity())}><Plus size={16} />新建活动</button>
    </div>
    {error ? <p role="alert">{error}</p> : !items ? <p role="status">正在加载活动…</p> : !items.length && <p className="cms-empty">暂无官方活动</p>}
    {items?.map((item) => <section key={item.id} className="cms-registry cms-activity">
      <div className="cms-section-title"><h2>{item.title}</h2><span>{item.published ? '已发布' : '草稿'}</span><button className="cms-button" onClick={() => setEditing(item)}>编辑</button></div>
      <div className="cms-dialog-body">
        <p>{item.startDate || '即日起'} — {item.endDate || '长期有效'}</p>
        <p>{item.rewards.map(({ days, reward }) => `${days} 天 · ${reward}`).join('　')}</p>
        <details><summary>签到记录（{item.participants.length} 人）</summary>
          {item.participants.map(({ code, days }) => <p key={code}><code>{code}</code> · {days} 天　{item.rewards.filter((tier) => days >= tier.days).map((tier) => tier.reward).join('、')}</p>)}
        </details>
      </div>
    </section>)}
    {editing && <ActivityEditor item={editing} onClose={() => setEditing(null)} onSaved={(saved) => {
      setItems([saved, ...items.filter((item) => item.id !== saved.id)])
      setEditing(null)
    }} />}
  </>
}
