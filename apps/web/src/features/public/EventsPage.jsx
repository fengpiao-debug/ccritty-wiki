// 文件作用：apps/web/src/features/public/EventsPage.jsx，负责公开 Wiki 内容展示。
import { Ticket } from 'lucide-react'
import { getTimelineTags } from '@artist-wiki/content-types'
import { Markdown } from './Markdown'
import { useTimeline } from './useTimeline'
import { TimelineTools, TimelineTags } from './TimelineTools'
import { TimelinePagination } from './TimelinePagination'
import { EventCard } from '../../components/EventCard'

export function EventsPage() {
  const timeline = useTimeline('events')
  const { entries, total, loading, error, query, selectedTag } = timeline
  return (
    <>
      <TimelineTools label="演出" placeholder="搜索演出、城市、场地、日期…" {...timeline} />
      {loading && <p className="empty-copy" role="status">正在加载演出…</p>}
      {!loading && (!error || entries.length > 0) && <p className="album-results timeline-results" role="status">共 {total} 场演出{query.trim() && ' · 搜索结果'}{selectedTag && ` · 标签：${selectedTag}`}</p>}
      {!loading && !error && !entries.length && <p className="empty-copy">{selectedTag ? '没有找到匹配的演出，试试其他标签或清空搜索。' : query.trim() ? '没有找到匹配的演出，试试其他关键词。' : '暂无演出，新的行程将在这里记录。'}</p>}
      <div className="event-timeline">
        {entries.map(({ item: event, timestamp, dateLabel }) => (
          <EventCard key={event.id} event={event} timestamp={timestamp} dateLabel={dateLabel} query={query} detailPath={`/news/events/${encodeURIComponent(event.id)}`}>
            <TimelineTags {...timeline} tags={getTimelineTags(event)} />
            {event.markdown && query.trim() && <details open>
              <summary>演出详情摘要</summary>
              <Markdown>{event.markdown}</Markdown>
            </details>}
            {event.status !== 'cancelled' && /^https?:\/\//i.test(event.ticketUrl) && <a className="source-link" href={event.ticketUrl} target="_blank" rel="noreferrer"><Ticket size={14} />购票 / 报名</a>}
          </EventCard>
        ))}
      </div>
      <TimelinePagination label="演出" {...timeline} />
    </>
  )
}
