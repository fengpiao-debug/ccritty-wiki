import { CalendarDays, Music2 } from 'lucide-react'
import { useSearchParams } from 'react-router-dom'
import { useContent } from './useContent'
import { PageHeading } from './PageHeading'
import { NewsPage } from './NewsPage'
import { EventsPage } from './EventsPage'
import '../../styles/gallery.css'
import '../../styles/timeline.css'

export default function TimelinePage() {
  const { content } = useContent()
  const [params, setParams] = useSearchParams()
  const showEvents = params.get('view') === 'events'
  function switchView(events) {
    const next = new URLSearchParams(params)
    if (events) next.set('view', 'events')
    else next.delete('view')
    setParams(next)
  }

  return <div className="content-page timeline-page">
    <div className="timeline-tree" aria-hidden="true" />
    <PageHeading title="动态" subtitle="News & Events" />
    <div className="timeline-switch" role="group" aria-label="动态栏目">
      <button aria-pressed={!showEvents} onClick={() => switchView(false)}><Music2 size={17} />歌曲动态</button>
      <button aria-pressed={showEvents} onClick={() => switchView(true)}><CalendarDays size={17} />演出信息</button>
    </div>
    <div className="timeline-columns" data-view={showEvents ? 'events' : 'songs'}>
      <section aria-label="歌曲动态" className="song-column">
        <h2 className="timeline-title"><Music2 />歌曲动态</h2>
        <NewsPage songs={content.songs} />
      </section>
      <section aria-label="演出信息" className="show-column">
        <h2 className="timeline-title"><CalendarDays />演出信息</h2>
        <EventsPage />
      </section>
    </div>
  </div>
}
