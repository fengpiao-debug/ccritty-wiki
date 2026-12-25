import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { X } from 'lucide-react'

export function originalImageUrl(src) {
  try {
    const address = new URL(src, window.location.origin)
    if (address.origin === window.location.origin && !address.username && !address.password
      && /^\/uploads\/images\/(?!\.)[A-Za-z0-9._-]+\.(?:avif|gif|jpe?g|png|webp)$/i.test(decodeURIComponent(address.pathname))) {
      return address.pathname.replace('/uploads/images/', '/uploads/original/images/') + address.search
    }
  } catch {}
  return src
}

export function ImagePreviewDialog({ src, alt, onClose, lockScroll = true }) {
  const dialogRef = useRef(null)
  const [failed, setFailed] = useState(false)

  useEffect(() => {
    const dialog = dialogRef.current
    const previousFocus = document.activeElement
    const previousOverflow = document.body.style.overflow
    dialog.showModal()
    if (lockScroll) document.body.style.overflow = 'hidden'
    return () => {
      dialog.close()
      if (lockScroll) document.body.style.overflow = previousOverflow
      if (previousFocus?.isConnected) previousFocus.focus({ preventScroll: true })
    }
  }, [lockScroll])

  return createPortal(<dialog ref={dialogRef} className="image-preview-dialog" aria-label={`图片预览：${alt}`}
    onCancel={(event) => { event.preventDefault(); event.stopPropagation(); onClose() }}
    onKeyDown={(event) => event.stopPropagation()}
    onClick={(event) => { event.stopPropagation(); if (event.target === event.currentTarget) onClose() }}>
    <button type="button" className="image-preview-close" aria-label="关闭图片预览" onClick={onClose}><X size={24} /></button>
    {failed ? <p role="alert">图片暂时无法加载，请关闭后重试。</p>
      : <img src={src} alt={alt} onError={() => setFailed(true)} />}
  </dialog>, document.body)
}

export function ImagePreview({ src, alt, className, label, children }) {
  const [open, setOpen] = useState(false)
  return <>
    <button type="button" className={`image-preview-trigger ${className || ''}`} aria-label={label || `查看${alt}原图`} aria-haspopup="dialog" onClick={() => setOpen(true)}>
      {children ?? <img src={src} alt={alt} loading="lazy" decoding="async" />}
    </button>
    {open && <ImagePreviewDialog key={src} src={originalImageUrl(src)} alt={alt} onClose={() => setOpen(false)} />}
  </>
}
