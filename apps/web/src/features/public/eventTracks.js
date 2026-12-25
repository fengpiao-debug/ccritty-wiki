function titleKey(text) {
  return String(text || '').normalize('NFKC').toLowerCase()
    .replace(/无暇/g, '无瑕').replace(/轮回纸境/g, '轮回之境')
    .replace(/[(【\[{].*?[)】\]}]/g, '')
    .replace(/[^\p{L}\p{N}]/gu, '').replace(/(纯歌版|剧情版|伴奏版|现场版|live版?|完整版|纯歌)$/, '')
}

function matchesTitle(key, candidate) {
  if (!key || !candidate) return false
  if (key === candidate) return true
  if (Math.min(key.length, candidate.length) < 2) return false
  return key.includes(candidate) || candidate.includes(key)
}

export function songLookup(songs) {
  const playable = songs.filter((song) => song.audioUrl?.trim() && !song.deletedAt)
    .map((song) => ({ song, key: titleKey(song.title) }))
  return (title) => {
    const key = titleKey(title)
    return playable.find((entry) => matchesTitle(key, entry.key))?.song
  }
}

export function splitSetlist(markdown = '', songs) {
  const lines = (markdown || '').split(/\r?\n/)
  const plain = (line) => line.replace(/\*\*|__/g, '').trim()
  const heading = lines.findIndex((line) => /^#*\s*(?:演出|现场)?(?:歌单|曲目单?)\s*[:：]?$/.test(plain(line)))
  const original = { before: markdown, tracks: [], after: '' }
  if (heading < 0) return original
  const lookup = songLookup(songs)
  const tracks = []
  let index = heading + 1
  let numbered = false
  for (; index < lines.length; index++) {
    const text = plain(lines[index])
    if (!text) continue
    const title = text.replace(/^(?:\d+[.、)）]|[-*+])\s*/, '').trim()
    if (text === title && (numbered || /^#|[:：]$/.test(text) || (tracks.length && !lines[index - 1].trim()))) break
    if (!titleKey(title) || /^(?:!\[|>|```|\|)/.test(title)) break
    numbered = text !== title
    tracks.push({ title, song: lookup(title) })
  }
  if (!tracks.length) return original
  return { before: lines.slice(0, heading + 1).join('\n'), tracks, after: lines.slice(index).join('\n') }
}

export function eventTracks(event, songs) {
  if (!Array.isArray(event.songIds)) return splitSetlist(event.markdown, songs).tracks
  const byId = new Map(songs.map((song) => [song.id, song]))
  return event.songIds.map((id) => byId.get(id)).filter(Boolean).map((song) => ({ title: song.title, song }))
}
