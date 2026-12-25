import { useEffect, useState } from 'react'
import { Check, Gift } from 'lucide-react'
import { apiRequest } from '../../lib/api'
import { PageHeading } from './PageHeading'
import { Markdown } from './Markdown'
import '../../styles/activities.css'

function Activity({ item }) {
  return <article className="official-activity">
    <header><h2>{item.title}</h2><p>{[item.startDate || '即日起', item.endDate || '长期有效'].join(' — ')}</p></header>
    {item.markdown && <Markdown>{item.markdown}</Markdown>}
    {item.kind !== 'general' && <CheckIn item={item} />}
  </article>
}

function CheckIn({ item }) {
  const [activity, setActivity] = useState(item)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const { startDate, active, checkedToday, days, rewards } = activity
  async function checkIn() {
    setError('')
    setBusy(true)
    try {
      const result = await apiRequest(`/activities/${activity.id}/checkin`, { method: 'POST', body: '{}' })
      setActivity(result.activity)
    } catch (err) { setError(err.message) }
    finally { setBusy(false) }
  }
  const future = startDate && startDate > new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Shanghai' }).format(new Date())
  return <>
    <div className="activity-action">
      <span aria-live="polite">累计签到 <strong>{days}</strong> 天</span>
      <button type="button" className="solid-button" disabled={busy || !active || checkedToday} onClick={checkIn}>
        {checkedToday && <Check size={16} />}{!active ? (future ? '尚未开始' : '活动已结束') : checkedToday ? '今日已签到' : busy ? '签到中…' : '今日签到'}
      </button>
    </div>
    {error && <p role="alert">{error}</p>}
    <ul>{rewards.map(({ days: target, reward }) => <li key={target}>
      <Gift size={18} />满 {target} 天<span>{reward}</span>
      <strong>{days >= target ? '已达成' : `还差 ${target - days} 天`}</strong>
    </li>)}</ul>
    <p className="muted-copy">北京时间每天可签到一次，进度绑定当前浏览器。更换浏览器或清除 Cookie 后将无法继续原进度。</p>
    {activity.code && <p>参与编号 <code>{activity.code}</code></p>}
  </>
}

export default function ActivitiesPage() {
  const [items, setItems] = useState(null)
  const [error, setError] = useState('')
  useEffect(() => {
    const controller = new AbortController()
    apiRequest('/activities', { signal: controller.signal }).then(({ activities }) => setItems(activities))
      .catch((err) => { if (!controller.signal.aborted) setError(err.message) })
    return () => controller.abort()
  }, [])
  return <div className="content-page activities-page">
    <PageHeading title="活动" subtitle="Official Events" />
    {error ? <p role="alert">{error}</p> : !items ? <p role="status">正在加载活动…</p> : !items.length ? <p className="empty-copy">暂无官方活动。</p> : items.map((item) => <Activity key={item.id} item={item} />)}
  </div>
}
