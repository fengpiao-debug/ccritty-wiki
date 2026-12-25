import { CalendarDays, MapPin, Ticket, ZoomIn } from 'lucide-react'
import { Link } from 'react-router-dom'
import { eventStatusLabel, isPendingEvent, PENDING_EVENT_NOTICE } from '@artist-wiki/content-types'
import { ImagePreview } from './ImagePreview'
import { SearchHighlight } from './SearchHighlight'
import '../styles/event-card.css'

export function EventCard({ event, dateLabel, timestamp, query, detailPath, children }) {
  const pending = isPendingEvent(event)
  const location = [event.city, event.venue].filter(Boolean).join(' · ')
  const showTime = timestamp != null && /[T ]\d\d:\d\d/.test(event.startsAt)
  const time = showTime ? new Date(timestamp).toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit', hour12: false }) : ''
  const status = event.deletedAt ? '已删除' : eventStatusLabel(event.status)
  const title = <SearchHighlight query={query}>{event.title}</SearchHighlight>
  return <article className={`show-card${detailPath ? ' has-detail' : ''}`}>
    <div className="show-poster">
      {event.cover
        ? detailPath ? <img src={event.cover} alt={event.title + '海报'} loading="lazy" /> : <ImagePreview className="show-image" src={event.cover} alt={event.title + '海报'} />
        : <div className="show-placeholder" aria-hidden="true"><Ticket size={34} strokeWidth={1} /><span>{event.city || '演出'}</span></div>}
      {status && <span className="show-status" data-status={event.deletedAt ? 'deleted' : event.status}><SearchHighlight query={query}>{status}</SearchHighlight></span>}
      {detailPath && event.cover && <ImagePreview className="poster-zoom" src={event.cover} alt={event.title + '海报'}><ZoomIn size={17} /></ImagePreview>}
    </div>
    <h2>{detailPath ? <Link to={detailPath}>{title}</Link> : title}</h2>
    <div className="show-meta"><CalendarDays size={14} /><time dateTime={timestamp == null ? undefined : event.startsAt}>
      {pending && timestamp != null && '拟定日期：'}<SearchHighlight query={query}>{dateLabel}</SearchHighlight>{time && ' ' + time}
    </time></div>
    {location && <div className="show-meta"><MapPin size={14} /><span><SearchHighlight query={query}>{location}</SearchHighlight></span></div>}
    {pending && <p className="show-notice">{PENDING_EVENT_NOTICE}</p>}
    {children}
  </article>
}
