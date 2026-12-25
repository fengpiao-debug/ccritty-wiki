const dateOptions = { year: 'numeric', month: '2-digit', day: '2-digit' }
const localDate = new Intl.DateTimeFormat('zh-CN', dateOptions)

export function timelineDate(value, formatter = localDate) {
  const timestamp = Date.parse(value)
  if (!Number.isFinite(timestamp)) return { timestamp: null, dateLabel: '日期待定' }
  // 仅含年月日的记录表示日历日期，跨时区浏览时也要保留当天。
  const dateLabel = /^\d{4}-\d{2}-\d{2}$/.test(value) ? value.replaceAll('-', '/') : formatter.format(timestamp)
  return { timestamp, dateLabel }
}

export function timelineEntries(items, dateField, sortOrder = 'desc', priorityFor = () => 0, timeZone) {
  const formatter = timeZone ? new Intl.DateTimeFormat('zh-CN', { ...dateOptions, timeZone }) : localDate
  return items.map((item) => ({ item, ...timelineDate(item[dateField], formatter) })).sort((a, b) => {
    const priority = Number(priorityFor(b.item)) - Number(priorityFor(a.item))
    if (priority) return priority
    if (a.timestamp === null) return b.timestamp === null ? 0 : 1
    if (b.timestamp === null) return -1
    return sortOrder === 'asc' ? a.timestamp - b.timestamp : b.timestamp - a.timestamp
  })
}
