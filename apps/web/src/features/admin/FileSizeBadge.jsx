const numberFormat = new Intl.NumberFormat('zh-CN', { maximumFractionDigits: 2 })

export function FileSizeBadge({ bytes, url, cover = false, missingLabel = '未设置' }) {
  if (!url) return <span className="cms-muted">{missingLabel}</span>
  if (!Number.isSafeInteger(bytes) || bytes < 0) return <span className="cms-muted">{cover ? '封面大小未知' : '大小未知'}</span>

  let size = `${numberFormat.format(bytes)} B`
  if (bytes >= 1024 * 1024) size = `${numberFormat.format(bytes / (1024 * 1024))} MB`
  else if (bytes >= 1024) size = `${numberFormat.format(bytes / 1024)} KB`
  return <span className="cms-badge neutral cms-file-size" title={`${numberFormat.format(bytes)} 字节`}>{cover ? `封面 ${size}` : size}</span>
}
