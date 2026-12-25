// 文件作用：apps/web/src/features/public/NewsPage.jsx，负责公开 Wiki 内容展示。
import { ExternalLink, Play } from 'lucide-react'
import { getTimelineTags, normalizeNewsKind } from '@artist-wiki/content-types'
import { usePlayer } from '../player/PlayerContext'
import { Markdown } from './Markdown'
import { useTimeline } from './useTimeline'
import { TimelineTools, TimelineTags } from './TimelineTools'
import { TimelinePagination } from './TimelinePagination'
import { SearchHighlight } from '../../components/SearchHighlight'
import { ImagePreview } from '../../components/ImagePreview'

function songForRelease(item, songs) {
  const title = item.title?.trim().replace(/^《(.+)》$/, '$1')
  if (!title) return undefined
  const matches = songs.filter((song) => song.title?.trim() === title && song.audioUrl)
  if (matches.length === 1) return matches[0]
  return matches.find((song) => song.releasedAt && song.releasedAt === item.publishedAt)
}

function ReleasePlayButton({ song, songs }) {
  const player = usePlayer()
  return <button type="button" className="play-circle" aria-label={'播放 ' + song.title} onClick={() => player.playSongs(songs, song.id)}>
    <Play size={15} />
  </button>
}

export function NewsPage({ songs = [] }) {
  const timeline = useTimeline('news')
  const { entries, total, loading, error, query, selectedTag, selectedKind, setSelectedKind } = timeline
  const kinds = [...new Set([...timeline.kinds, selectedKind].filter(Boolean))]
    .sort((a, b) => a.localeCompare(b, 'zh-CN'))
  return (
    <>
      <TimelineTools label="动态" placeholder="搜索歌曲、正文、日期、标签…" {...timeline}>
        {kinds.length > 0 && <div className="timeline-tag-filter" role="group" aria-label="动态标识筛选">
          <span>标识</span>
          <button type="button" aria-pressed={!selectedKind} onClick={() => setSelectedKind('')}>全部标识</button>
          {kinds.map((kind) => <button type="button" key={kind} aria-pressed={selectedKind === kind} onClick={() => setSelectedKind(kind)}>{kind}</button>)}
        </div>}
      </TimelineTools>
      {loading && <p className="empty-copy" role="status">正在加载动态…</p>}
      {!loading && (!error || entries.length > 0) && <p className="album-results timeline-results" role="status">共 {total} 条动态{query.trim() && ' · 搜索结果'}{selectedKind && ` · 标识：${selectedKind}`}{selectedTag && ` · 标签：${selectedTag}`}</p>}
      {!loading && !error && !entries.length && <p className="empty-copy">{selectedKind ? '没有找到匹配的动态，试试其他标识、标签或清空搜索。' : selectedTag ? '没有找到匹配的动态，试试其他标签或清空搜索。' : query.trim() ? '没有找到匹配的动态，试试其他关键词。' : '暂无动态，新的消息将在这里记录。'}</p>}
      <ol className="news-timeline" aria-label="动态时间线">
        {entries.map(({ item, timestamp, dateLabel }) => {
          const song = songForRelease(item, songs)
          const cover = item.cover || song?.cover || song?.coverUrl
          const kind = normalizeNewsKind(item.newsKind)
          return <li className="news-timeline-item" key={item.id}>
            {cover && <ImagePreview className="news-cover" src={cover} alt={item.title + '配图'} />}
            <article className="news-entry">
              <div className="news-topline">
                <time dateTime={timestamp === null ? undefined : item.publishedAt}><SearchHighlight query={query}>{dateLabel}</SearchHighlight></time>
                {item.sourceName && <span><SearchHighlight query={query}>{item.sourceName}</SearchHighlight></span>}
                {kind && <button type="button" className="news-kind" aria-label={'动态标识：' + kind} aria-pressed={selectedKind === kind} onClick={() => setSelectedKind(selectedKind === kind ? '' : kind)}><SearchHighlight query={query}>{kind}</SearchHighlight></button>}
              </div>
              <div className="release-heading">
                <h2><SearchHighlight query={query}>{item.title}</SearchHighlight></h2>
                {song && <ReleasePlayButton song={song} songs={songs} />}
              </div>
              <TimelineTags {...timeline} tags={getTimelineTags(item)} />
              {item.markdown && <details open={!!query.trim()}>
                <summary>歌曲介绍</summary>
                <Markdown>{item.markdown}</Markdown>
              </details>}
              {item.sourceUrl && <a className="source-link" href={item.sourceUrl} target="_blank" rel="noreferrer">查看来源 <ExternalLink size={14} /></a>}
            </article>
          </li>
        })}
      </ol>
      <TimelinePagination label="动态" {...timeline} />
    </>
  )
}
