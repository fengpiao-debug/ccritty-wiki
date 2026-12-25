// 文件作用：编辑者按授权栏目浏览内容表格，分离查看、编辑、删除与版本操作，避免全内容堆叠。
import { useCallback, useEffect, useState } from 'react'
import { ArrowDown, ArrowUp, Eye, History, Pencil, Plus, RefreshCw, Search, Trash2, UploadCloud } from 'lucide-react'
import { contentApi } from '../../lib/api'
import { useAuth } from '../auth/AuthContext'
import { ContentEditorDialog } from './ContentEditorDialog'
import { VersionHistoryPanel } from './VersionHistoryPanel'
import { AdminDialog } from './AdminDialog'
import { BatchSongUploadDialog } from './BatchSongUploadDialog'
import { FileSizeBadge } from './FileSizeBadge'
import { createId, normalizePhotoAlbum, matchesPhotoAlbum, PHOTO_CATEGORIES, photoCategoryLabel, photoAuthorLabel } from '@artist-wiki/content-types'
import { EventCard } from '../../components/EventCard'
import { eventStatusLabel, fuzzyMatches, getTimelineTags, matchesSong, matchesVideo, timelineDate, VIDEO_CATEGORIES } from '@artist-wiki/content-types'
import { SearchHighlight } from '../../components/SearchHighlight'
import { LyricsSearchExcerpt } from '../../components/LyricsSearchExcerpt'

export function ContentManagementPage({ module }) {
  const auth = useAuth()
  const canWrite = auth.can(`${module.scope}.write`)
  const [items, setItems] = useState([])
  const [eventMedia, setEventMedia] = useState({})
  const [audioSizes, setAudioSizes] = useState({})
  const [query, setQuery] = useState('')
  const [filter, setFilter] = useState('active')
  const [category, setCategory] = useState('all')
  const [sortOrder, setSortOrder] = useState('desc')
  const isAlbum = module.type === 'photo'
  const isEvent = module.type === 'event'
  const isSong = module.type === 'song'
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [editing, setEditing] = useState(null)
  const [batchUploading, setBatchUploading] = useState(false)
  const [history, setHistory] = useState(null)
  const [deleting, setDeleting] = useState(null)
  const [busy, setBusy] = useState(false)
  const reload = useCallback(async () => {
    setLoading(true); setError('')
    try {
      const content = await contentApi.getAdminContent({ audioSizes: isSong })
      if (isEvent) setEventMedia({ songs: content.songs, videos: content.videos })
      const collection = content[module.key]
      setItems(Array.isArray(collection) ? collection : collection ? [collection] : [])
      setAudioSizes(content.audioSizes || {})
    } catch (err) { setError(err.message) } finally { setLoading(false) }
  }, [module.key, isSong, isEvent])
  useEffect(() => { reload() }, [reload])
  const visible = items.filter((item) => (filter === 'all' || (filter === 'deleted' ? !!item.deletedAt : !item.deletedAt)) && (isAlbum
    ? (category === 'all' || normalizePhotoAlbum(item).category === category) && matchesPhotoAlbum(item, query, { includePrivate: true })
    : module.type === 'song' ? matchesSong(item, query)
      : module.type === 'video' ? (category === 'all' || (item.category || 'other') === category) && matchesVideo(item, query)
        : isEvent ? fuzzyMatches([item.title, item.city, item.venue, item.performers, item.startsAt, timelineDate(item.startsAt).dateLabel, eventStatusLabel(item.status), ...getTimelineTags(item)], query)
          : (item.title || item.artistName || '').includes(query))).sort((a, b) => {
    if (isEvent && (a.status === 'cancelled') !== (b.status === 'cancelled')) {
      return a.status === 'cancelled' ? 1 : -1
    }
    const aTime = Date.parse(a.updatedAt)
    const bTime = Date.parse(b.updatedAt)
    if (!Number.isFinite(aTime)) return Number.isFinite(bTime) ? 1 : 0
    if (!Number.isFinite(bTime)) return -1
    return sortOrder === 'asc' ? aTime - bTime : bTime - aTime
  })
  const formatTime = (value) => Number.isFinite(Date.parse(value)) ? new Date(value).toLocaleString('zh-CN', { hour12: false }) : '—'
  async function remove() {
    setBusy(true); setError('')
    let locked = false
    try {
      await contentApi.lock(module.type, deleting.id); locked = true
      await contentApi.deleteContent(module.type, deleting.id)
      setNotice('内容已删除，历史版本保留'); setDeleting(null); await reload()
    } catch (err) { setError(err.message) }
    finally { if (locked) await contentApi.unlock(module.type, deleting.id).catch(() => {}); setBusy(false) }
  }
  const sortButton = <button type="button" className="cms-table-sort" title={`点击切换为${sortOrder === 'desc' ? '最早' : '最新'}更新优先`} onClick={() => setSortOrder((order) => order === 'desc' ? 'asc' : 'desc')}>
    更新时间 {sortOrder === 'desc' ? <ArrowDown size={14} aria-hidden="true" /> : <ArrowUp size={14} aria-hidden="true" />}<span>{sortOrder === 'desc' ? '最新' : '最早'}</span>
  </button>
  function actions(item) {
    return <div className="cms-row-actions">
      {!item.deletedAt && <button className="cms-icon" title={canWrite ? '编辑' : '查看'} aria-label={`${canWrite ? '编辑' : '查看'} ${item.title || item.artistName}`} onClick={() => setEditing(item)}>{canWrite ? <Pencil size={16} /> : <Eye size={16} />}</button>}
      {auth.can('content.rollback') && <button className="cms-icon" title="历史版本" aria-label="历史版本" onClick={() => setHistory(item)}><History size={16} /></button>}
      {canWrite && !item.deletedAt && module.type !== 'profile' && <button className="cms-icon danger" title="删除" aria-label={`删除 ${item.title}`} onClick={() => { setError(''); setDeleting(item) }}><Trash2 size={16} /></button>}
    </div>
  }
  return <>
    <div className="cms-page-heading"><div><h1>{module.label}</h1><p>内容管理 / {module.label}</p></div>{canWrite && module.type !== 'profile' && <div className="cms-batch-actions">
      {module.type === 'song' && <button className="cms-button" onClick={() => setBatchUploading(true)}><UploadCloud size={17} />批量上传歌曲</button>}
      <button className="cms-button primary" onClick={() => setEditing({ id: createId(module.type), type: module.type, title: '' })}><Plus size={17} />{isAlbum ? '新增图集 / 批量上传图片' : isEvent ? '新增活动' : '新增内容'}</button>
    </div>}</div>
    {error && !deleting && <p className="cms-alert error" role="alert">{error}</p>}
    {notice && <p className="cms-alert success" role="status">{notice}</p>}
    <section className="cms-registry">
      <div className="cms-section-title"><h2>内容列表 <span>{items.length}</span></h2><span className={`cms-badge ${canWrite ? 'green' : 'neutral'}`}>{canWrite ? '可编辑' : '只读'}</span></div>
      <div className="cms-toolbar"><label className="cms-search"><Search size={17} /><input aria-label="搜索内容" placeholder={isAlbum || module.type === 'video' ? "搜索标题、作者、时间、地点、关键词" : module.type === 'song' ? "搜索歌名、歌手、专辑、歌词" : isEvent ? "搜活动、城市、场地、日期或标签" : "搜索标题"} value={query} onChange={(e) => setQuery(e.target.value)} /></label>{(isAlbum || module.type === 'video') && <select aria-label={isAlbum ? "筛选图集分类" : "筛选视频分类"} value={category} onChange={(e) => setCategory(e.target.value)}><option value="all">全部分类</option>{(isAlbum ? PHOTO_CATEGORIES : VIDEO_CATEGORIES).map((item) => <option key={item.value} value={item.value}>{item.label}</option>)}</select>}<select aria-label="筛选内容状态" value={filter} onChange={(e) => setFilter(e.target.value)}><option value="active">正常内容</option><option value="deleted">已删除</option><option value="all">全部状态</option></select><button className="cms-icon" title="刷新内容" aria-label="刷新内容" disabled={loading} onClick={reload}><RefreshCw size={17} /></button></div>
      {isEvent ? <div className="cms-shows">
        {sortButton}
        {loading || !visible.length
          ? <p className="cms-table-empty">{loading ? '正在加载活动…' : items.length ? '暂无匹配的活动' : canWrite ? '暂无活动，点击「新增活动」录入演出信息。' : '暂无活动'}</p>
          : <div className="cms-show-grid">{visible.map((item) => {
            const { timestamp, dateLabel } = timelineDate(item.startsAt)
            return <EventCard key={item.id} event={item} dateLabel={dateLabel} timestamp={timestamp} query={query}>
              <div className="cms-show-actions"><span>更新于 {formatTime(item.updatedAt)}</span>{actions(item)}</div>
            </EventCard>
          })}</div>}
      </div> : <div className="cms-table-scroll"><table className="cms-table"><thead><tr><th>标题</th>{isSong && <th scope="col">音频大小</th>}<th>{isAlbum ? '图集信息' : '内容编号'}</th><th aria-sort={sortOrder === 'desc' ? 'descending' : 'ascending'}>
        {sortButton}
      </th><th>状态</th><th>操作</th></tr></thead><tbody>
        {!loading && visible.map((item) => <tr key={item.id}>
          <td><div className={isAlbum ? 'cms-album-list-title' : ''}>{isAlbum && normalizePhotoAlbum(item).url && <img src={normalizePhotoAlbum(item).url} alt="" loading="lazy" />}<div><strong><SearchHighlight query={query}>{item.title || item.artistName || '未命名'}</SearchHighlight></strong>{isAlbum ? <small><SearchHighlight query={query}>{photoCategoryLabel(normalizePhotoAlbum(item).category)}</SearchHighlight> · {normalizePhotoAlbum(item).images.length} 张</small> : item.artist && <small><SearchHighlight query={query}>{item.artist}</SearchHighlight></small>}</div></div>{isSong && <LyricsSearchExcerpt lyrics={item.lyrics} query={query} />}</td>
          {isSong && <td><FileSizeBadge bytes={audioSizes[item.id]} url={item.audioUrl} missingLabel="无音源" /></td>}
          <td className="cms-muted">{isAlbum ? <><span><SearchHighlight query={query}>{photoAuthorLabel(normalizePhotoAlbum(item))}</SearchHighlight></span><small><SearchHighlight query={query}>{[item.publishedAt?.replace('T', ' '), item.location].filter(Boolean).join(' · ') || '—'}</SearchHighlight></small></> : item.id}</td><td className="cms-muted">{formatTime(item.updatedAt)}</td><td><span className={`cms-badge ${item.deletedAt ? 'neutral' : 'green'}`}>{item.deletedAt ? '已删除' : '正常'}</span></td><td>{actions(item)}</td></tr>)}
        {(loading || !visible.length) && <tr><td colSpan={isSong ? 6 : 5} className="cms-table-empty">{loading ? '正在加载内容…' : '暂无匹配的内容'}</td></tr>}
      </tbody></table></div>}
      <div className="cms-pagination"><span>共 {visible.length} 条内容</span></div>
    </section>
    {editing && <ContentEditorDialog item={editing} module={module} eventMedia={eventMedia} canWrite={canWrite} onClose={() => setEditing(null)} onSaved={() => { setEditing(null); setNotice('内容已保存，历史版本已生成'); reload() }} />}
    {batchUploading && canWrite && module.type === 'song' && <BatchSongUploadDialog onClose={() => setBatchUploading(false)} onSaved={(count) => { setNotice(`已保存 ${count} 首歌曲，历史版本已生成`); reload() }} />}
    {history && <VersionHistoryPanel item={history} module={module} eventMedia={eventMedia} canWrite={canWrite} onClose={() => setHistory(null)} onRestored={() => { setHistory(null); setNotice('已恢复为新版本'); reload() }} />}
    {deleting && <AdminDialog title="删除内容" onClose={() => setDeleting(null)} busy={busy}><div className="cms-dialog-body"><p>确认删除「{deleting.title}」？历史版本将保留。</p>{error && <p className="cms-alert error" role="alert">{error}</p>}</div><footer className="cms-dialog-footer"><button className="cms-button" disabled={busy} onClick={() => setDeleting(null)}>取消</button><button className="cms-button danger" disabled={busy} onClick={remove}>确认删除</button></footer></AdminDialog>}
  </>
}
