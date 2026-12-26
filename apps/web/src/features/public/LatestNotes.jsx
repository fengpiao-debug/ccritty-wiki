import { useEffect, useMemo, useRef, useState } from 'react'
import { ArrowUpRight, ChevronDown, ChevronUp, Pause, Play } from 'lucide-react'
import { Link } from 'react-router-dom'
import { isPendingEvent, normalizeNewsKind, timelineEntries } from '@artist-wiki/content-types'
import { contentApi } from '../../lib/api'

const visibleRows = 3

function entriesFor({ news, events }) {
  // 兼容旧版首页缓存：演出可能只有统计字段，动态也可能不是新歌。
  const releases = news.filter((item) => normalizeNewsKind(item.newsKind) === '新歌发布')
  const shows = events.filter((item) => item.title && item.status !== 'cancelled')
  return timelineEntries([
    ...releases.map((item) => ({ ...item, date: item.publishedAt, kind: '新歌发布', to: '/news?kind=新歌发布' })),
    ...shows.map((item) => ({ ...item, date: item.startsAt, kind: isPendingEvent(item) ? '演出待官宣' : '演出信息', to: `/news/events/${encodeURIComponent(item.id)}` })),
  ], 'date').filter(({ timestamp }) => timestamp !== null)
}

function useLatestNotes(content, section, reading) {
  const [fresh, setFresh] = useState(null)
  const [visible, setVisible] = useState(() => typeof IntersectionObserver === 'undefined')
  useEffect(() => {
    if (typeof IntersectionObserver === 'undefined') return
    const observer = new IntersectionObserver(([entry]) => setVisible(entry.isIntersecting))
    observer.observe(section.current)
    return () => observer.disconnect()
  }, [section])

  useEffect(() => {
    if (reading) return
    let controller
    async function refresh() {
      if (document.hidden) return
      controller?.abort()
      const request = new AbortController()
      controller = request
      try {
        const next = await contentApi.getLatest(request.signal)
        if (!request.signal.aborted && Array.isArray(next.news) && Array.isArray(next.events)) setFresh(next)
      } catch {
        // 短暂离线时继续展示上一次成功加载的近讯。
      }
    }
    const timer = setInterval(refresh, 60_000)
    document.addEventListener('visibilitychange', refresh)
    return () => {
      clearInterval(timer)
      document.removeEventListener('visibilitychange', refresh)
      controller?.abort()
    }
  }, [reading])
  const entries = useMemo(() => entriesFor(fresh || content), [fresh, content])
  return { entries, visible }
}

function Note({ entry: { item, dateLabel }, hidden }) {
  const date = /^\d{4}-\d{2}-\d{2}$/.test(item.date) ? item.date.replaceAll('-', '/') : dateLabel
  return <Link to={item.to} className="latest-item" aria-hidden={hidden || undefined} inert={hidden}>
    <time dateTime={item.date}>{date}</time>
    <span className="latest-item-content">
      <strong>{item.title}</strong>
      <span className="news-kind latest-kind">{item.kind}</span>
    </span>
    <ArrowUpRight size={17} />
  </Link>
}

export function LatestNotes({ content, loading }) {
  const section = useRef(null)
  const [hovered, setHovered] = useState(false)
  const [focused, setFocused] = useState(false)
  const reading = hovered || focused
  const { entries, visible } = useLatestNotes(content, section, reading)
  const [paused, setPaused] = useState(() => Boolean(window.matchMedia?.('(prefers-reduced-motion: reduce)').matches))
  const [position, setPosition] = useState({ index: 0 })
  const order = JSON.stringify(entries.map(({ item }) => [item.kind, item.id, item.date]))
  const { index, direction } = position.order === order ? position : { index: 0 }
  const count = entries.length
  const rotating = count > visibleRows
  const move = (step) => setPosition({ order, index: (index + step + count) % count, direction: step })

  useEffect(() => {
    if (!rotating || !visible || paused || reading) return
    const timer = setTimeout(() => setPosition({ order, index: (index + 1) % count, direction: 1 }), 4000)
    return () => clearTimeout(timer)
  }, [rotating, visible, paused, reading, order, index, count])

  const rows = [...entries.slice(index), ...entries.slice(0, index)]
  return <section className="content-band latest-band" aria-label="近讯"
    ref={section} onPointerEnter={(event) => { if (event.pointerType === 'mouse') setHovered(true) }}
    onPointerLeave={() => setHovered(false)}
    onFocus={(event) => setFocused(event.target.matches(':focus-visible'))}
    onBlur={() => setFocused(false)}>
    <div className="latest-heading">
      <Link to="/news" className="section-label"><strong>近讯</strong><small>Latest Notes</small></Link>
      {rotating && <div className="latest-controls">
        <button type="button" className="icon-button" aria-label="上一条近讯" onClick={() => move(-1)}><ChevronUp size={17} /></button>
        <button type="button" className="icon-button" aria-label={paused ? '继续轮播' : '暂停轮播'} onClick={() => setPaused(!paused)}>
          {paused ? <Play size={14} /> : <Pause size={14} />}
        </button>
        <button type="button" className="icon-button" aria-label="下一条近讯" onClick={() => move(1)}><ChevronDown size={17} /></button>
      </div>}
    </div>
    <div className="latest-list">
      {!count && <p className="empty-copy">{loading ? '正在展开档案...' : '暂无近讯'}</p>}
      <div key={index} className="latest-track" data-direction={direction}>
        {rows.map((entry, i) => <Note key={`${entry.item.kind}-${entry.item.id}`} entry={entry} hidden={i >= visibleRows} />)}
      </div>
    </div>
  </section>
}
