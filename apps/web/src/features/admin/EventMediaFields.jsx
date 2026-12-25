import { useState } from 'react'
import { ArrowDown, ArrowUp, Trash2 } from 'lucide-react'
import { createId, fuzzyMatches, MAX_ALBUM_IMAGES } from '@artist-wiki/content-types'
import { BatchUploadDropzone } from './BatchUploadDropzone'

function ListActions({ label, items, index, onChange }) {
  function move(offset) {
    const next = [...items]
    next.splice(index, 1)
    next.splice(index + offset, 0, items[index])
    onChange(next)
  }
  return <div className="cms-row-actions">
    <button type="button" className="cms-icon" aria-label={`上移${label}`} disabled={!index} onClick={() => move(-1)}><ArrowUp size={16} /></button>
    <button type="button" className="cms-icon" aria-label={`下移${label}`} disabled={index === items.length - 1} onClick={() => move(1)}><ArrowDown size={16} /></button>
    <button type="button" className="cms-icon danger" aria-label={`移除${label}`} onClick={() => onChange(items.filter((_, i) => i !== index))}><Trash2 size={16} /></button>
  </div>
}

function EventPhotos({ images = [], disabled, uploads, onChange, onBusyChange }) {
  const [busy, setBusy] = useState(false)
  function append({ url }) {
    const image = { id: createId('image'), url, description: '' }
    onChange((current) => ({ images: [...(current.images || []), image] }))
  }
  function describe(id, description) {
    onChange((current) => ({ images: current.images.map((image) => image.id === id ? { ...image, description } : image) }))
  }
  return <div className="cms-album-editor">
    <div className="cms-album-section"><h3>演出返图 <span>{images.length} 张</span></h3></div>
    {uploads && !disabled && <BatchUploadDropzone category="image" label="批量上传演出返图" inputLabel="选择演出返图" buttonLabel="选择返图"
      maxFiles={MAX_ALBUM_IMAGES - images.length} limitMessage={`每场演出最多 ${MAX_ALBUM_IMAGES} 张返图`}
      onUploaded={append} onBusyChange={(active) => { setBusy(active); onBusyChange?.(active) }} />}
    <div className="cms-album-images">
      {images.map((image, index) => <section key={image.id} className="cms-album-image">
        <div className="cms-album-thumb"><img src={image.url} alt={`返图 ${index + 1}`} loading="lazy" /><span>{index + 1}</span></div>
        <div className="cms-album-image-fields">
          <label>返图 {index + 1} 说明<textarea disabled={disabled} rows={3} maxLength={2000} value={image.description || ''}
            placeholder="可填写摄影署名或照片说明" onChange={(e) => describe(image.id, e.target.value)} /></label>
          {!disabled && !busy && <ListActions label={`返图 ${index + 1}`} items={images} index={index} onChange={(next) => onChange({ images: next })} />}
        </div>
      </section>)}
    </div>
  </div>
}

function mediaLabel(item) {
  return [item.title, item.artist, item.album, item.authorName, item.bvid, item.deletedAt && '已删除'].filter(Boolean).join(' · ')
}

function MediaPicker({ label, catalog, ids = [], onChange, disabled }) {
  const [query, setQuery] = useState('')
  const byId = new Map(catalog?.map((item) => [item.id, item]))
  const available = catalog?.filter((item) => !item.deletedAt && !ids.includes(item.id))
  const matches = available?.filter((item) => fuzzyMatches([mediaLabel(item)], query))
  return <section className="cms-event-picker">
    <h4>演出{label}</h4>
    {!disabled && (available?.length ? <>
      <input type="search" aria-label={`搜索${label}`} placeholder={`搜索${label}`} value={query}
        onChange={(e) => setQuery(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') e.preventDefault() }} />
      <select aria-label={`添加${label}`} value="" disabled={!matches.length} onChange={(e) => {
        onChange([...ids, e.target.value])
        setQuery('')
      }}>
        <option value="" disabled>{matches.length ? `选择${label}添加` : `未找到匹配的${label}`}</option>
        {matches.map((item) => <option key={item.id} value={item.id}>{mediaLabel(item)}</option>)}
      </select>
    </> : <p className="cms-muted">{catalog ? `暂无更多${label}，可在「${label}管理」中添加。` : `需${label}读取权限才能选择${label}。`}</p>)}
    <ol aria-label={`已关联的${label}`}>
      {ids.map((id, index) => {
        const item = byId.get(id)
        const title = item ? mediaLabel(item) : `暂不可用 · ${id}`
        return <li key={id}>
          <span>{index + 1}. {title}</span>
          {!disabled && <ListActions label={`${label} ${item?.title || id}`} items={ids} index={index} onChange={onChange} />}
        </li>
      })}
    </ol>
  </section>
}

export function EventMediaFields({ value, catalog = {}, disabled, canEditImages, uploads, onChange, onBusyChange }) {
  return <>
    <EventPhotos images={value.images} disabled={disabled || !canEditImages} uploads={uploads} onChange={onChange} onBusyChange={onBusyChange} />
    <div className="cms-album-section"><h3>演出内容</h3></div>
    <div className="cms-form-grid">
      <MediaPicker label="歌曲" catalog={catalog.songs} ids={value.songIds} disabled={disabled} onChange={(songIds) => onChange({ songIds })} />
      <MediaPicker label="视频" catalog={catalog.videos} ids={value.videoIds} disabled={disabled} onChange={(videoIds) => onChange({ videoIds })} />
    </div>
  </>
}
