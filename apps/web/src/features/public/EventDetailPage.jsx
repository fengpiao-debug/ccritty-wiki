import { useEffect, useState } from 'react'
import { Link, useParams, useSearchParams } from 'react-router-dom'
import { ArrowLeft, CalendarDays, ExternalLink, MapPin, Play, Ticket, Users } from 'lucide-react'
import { eventStatusLabel, isPendingEvent, parseBilibili, PENDING_EVENT_NOTICE, timelineDate, photoAuthorLabel } from '@artist-wiki/content-types'
import { ImagePreview } from '../../components/ImagePreview'
import { apiRequest } from '../../lib/api'
import { usePlayer } from '../player/PlayerContext'
import { Markdown } from './Markdown'
import { useContent } from './useContent'
import { VideoPlayer } from './VideoPage'
import { eventTracks, splitSetlist } from './eventTracks'
import '../../styles/event-detail.css'

function Performance({ event }) {
  const { dateLabel, timestamp } = timelineDate(event.startsAt)
  const time = timestamp != null && /[T ]\d\d:\d\d/.test(event.startsAt)
    ? new Date(timestamp).toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit', hour12: false }) : ''
  const pending = isPendingEvent(event)
  return <header className="performance">
    {event.cover && <ImagePreview className="performance-cover" src={event.cover} alt={event.title + '海报'} />}
    <div>
      <p className="performance-status">{eventStatusLabel(event.status)}</p>
      <h1>{event.title}</h1>
      <dl>
        <div><dt><CalendarDays />时间</dt><dd>{pending && timestamp != null && '拟定 '}{dateLabel} {time}</dd></div>
        <div><dt><MapPin />地点</dt><dd>{[event.city, event.venue].filter(Boolean).join(' · ') || '待公布'}</dd></div>
        <div><dt><Users />演出嘉宾</dt><dd>{event.performers || '待补充'}</dd></div>
      </dl>
      {pending && <p className="muted-copy">{PENDING_EVENT_NOTICE}</p>}
      {event.status !== 'cancelled' && /^https?:\/\//i.test(event.ticketUrl) && <a className="solid-button" target="_blank" rel="noreferrer" href={event.ticketUrl}><Ticket size={18} />前往购票<ExternalLink size={14} /></a>}
    </div>
  </header>
}

function Photos({ event, albums }) {
  const images = Array.isArray(event.images) ? event.images : albums.filter((album) => album.title === event.title)
    .flatMap((album) => album.images.map((image) => ({ ...image, author: photoAuthorLabel(album) })))
  if (!images.length) return <p className="empty-copy">暂无演出返图。</p>
  return <div className="performance-photos">{images.map((image, index) => <figure key={image.id || image.url}>
    <ImagePreview src={image.url} alt={image.description || `${event.title}返图 ${index + 1}`} />
    <figcaption>{[image.description, image.author].filter(Boolean).join(' · ')}</figcaption>
  </figure>)}</div>
}

function linkedVideo(video) {
  if (!video) return null
  try {
    const { bvid, embedUrl } = parseBilibili(video.embedUrl || video.bvid)
    const page = new URL(embedUrl).searchParams.get('page')
    return { ...video, playableUrl: embedUrl.replace('autoplay=0', 'autoplay=1'), href: `https://www.bilibili.com/video/${bvid}?p=${page}` }
  } catch { return null }
}

function TrackList({ tracks }) {
  const player = usePlayer()
  const queue = tracks.map((track) => track.song).filter((song) => song?.audioUrl)
  return <ol className="performance-tracks">{tracks.map(({ title, song }, index) => <li key={index}>
    {song?.audioUrl ? <button type="button" aria-label={'播放 ' + title} onClick={() => player.playSongs(queue, song.id)}>
      <span>{title}</span><span className="play-circle"><Play size={15} /></span>
    </button> : <div><span>{title}</span><small>暂无音源</small></div>}
  </li>)}</ol>
}

function Details({ event, songs }) {
  const { before, tracks, after } = splitSetlist(event.markdown || '', songs)
  const playlist = tracks.length ? tracks : eventTracks(event, songs)
  if (!before && !playlist.length) return <p className="empty-copy">暂无更多演出详情。</p>
  return <section className="performance-details">
    {before && <Markdown>{before}</Markdown>}
    {!!playlist.length && <TrackList tracks={playlist} />}
    {after && <Markdown>{after}</Markdown>}
  </section>
}

function Media({ event, content }) {
  const player = usePlayer()
  const [video, setVideo] = useState(null)
  const tracks = eventTracks(event, content.songs)
  const videos = (event.videoIds || []).map((id) => linkedVideo(content.videos.find((item) => item.id === id))).filter(Boolean)
  if (!tracks.length && !videos.length) return <p className="empty-copy">暂无演出歌曲或视频。</p>
  return <div className="performance-media">
    {!!tracks.length && <section><h2>演出歌曲</h2><TrackList tracks={tracks} /></section>}
    {!!videos.length && <section><h2>演出视频</h2>{videos.map((item) => <div className="performance-video" key={item.id}>
      <span>{item.title}</span><button type="button" className="text-link" onClick={() => {
        if (player.state.isPlaying) player.toggle()
        setVideo(item)
      }}><Play size={15} />站内播放</button><a className="text-link" href={item.href} target="_blank" rel="noreferrer">前往 B 站<ExternalLink size={14} /></a>
    </div>)}</section>}
    {video && <VideoPlayer video={video} onClose={() => setVideo(null)} />}
  </div>
}

const sections = { details: '演出详情', photos: '演出返图', media: '演出内容' }

export default function EventDetailPage() {
  const { id } = useParams()
  const [params, setParams] = useSearchParams()
  const section = Object.hasOwn(sections, params.get('section')) ? params.get('section') : 'details'
  const { content } = useContent()
  const [result, setResult] = useState({})
  useEffect(() => {
    const controller = new AbortController()
    apiRequest(`/events/${encodeURIComponent(id)}`, { signal: controller.signal }).then((event) => {
      if (!controller.signal.aborted) setResult({ id, event })
    }).catch((error) => {
      if (!controller.signal.aborted) setResult({ id, error: error.status === 404 ? error.message : '演出暂时无法加载，请刷新重试。' })
    })
    return () => controller.abort()
  }, [id])
  const { event, error } = result.id === id ? result : {}
  return <article className="content-page performance-page">
    <Link className="text-link" to="/news?view=events"><ArrowLeft size={16} />返回演出信息</Link>
    {error ? <p role="alert">{error}</p> : !event ? <p role="status">正在加载演出…</p> : <>
      <Performance event={event} />
      <div className="performance-tabs" role="group" aria-label="演出栏目">{Object.entries(sections).map(([key, label]) =>
        <button type="button" key={key} aria-pressed={section === key} onClick={() => setParams(key === 'details' ? {} : { section: key }, { replace: true })}>{label}</button>)}</div>
      {section === 'details' && <Details event={event} songs={content.songs} />}
      {section === 'photos' && <Photos event={event} albums={content.photos} />}
      {section === 'media' && <Media event={event} content={content} />}
    </>}
  </article>
}
