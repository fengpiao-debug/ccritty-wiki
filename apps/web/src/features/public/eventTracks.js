function titleKey(text) {
  return String(text || '').normalize('NFKC').toLowerCase()
    .replace(/无暇/g, '无瑕').replace(/[(【\[{].*?[)】\]}]/g, '')
    .replace(/[^\p{L}\p{N}]/gu, '').replace(/(纯歌版|剧情版|伴奏版|现场版|live版?|完整版|纯歌)$/, '')
}

function matchesTitle(key, candidate) {
  if (key === candidate) return true
  if (Math.min(key.length, candidate.length) < 2) return false
  return key.includes(candidate) || candidate.includes(key)
}

export function eventTracks(event, songs) {
  if (Array.isArray(event.songIds)) {
    const byId = new Map(songs.map((song) => [song.id, song]))
    return event.songIds.map((id) => byId.get(id)).filter(Boolean).map((song) => ({ title: song.title, song }))
  }
  const playable = songs.filter((song) => song.audioUrl).map((song) => ({ song, key: titleKey(song.title) }))
  const tracks = []
  let inList = false
  for (const line of (event.markdown || '').split(/\r?\n/)) {
    const text = line.replace(/\*\*|__/g, '').trim()
    if (!text) continue
    if (/^#*\s*(?:演出|现场)?(?:歌单|曲目|曲目单)\s*[:：]?$/.test(text)) { inList = true; continue }
    if (!inList) continue
    const title = text.replace(/^(?:\d+[.、)）]|[-*+])\s*/, '').trim()
    if (text === title && /^#|[:：]$/.test(text)) break
    const key = titleKey(title)
    if (!key) continue
    const match = playable.find((entry) => matchesTitle(key, entry.key))
    tracks.push({ title, song: match?.song })
  }
  return tracks
}
