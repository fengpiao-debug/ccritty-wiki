import { expect, it } from 'vitest'
import { eventTracks, songLookup, splitSetlist } from './eventTracks'

const songs = [
  { id: 'missing', title: '夜色无瑕' },
  { id: 'first', title: '夜色无暇', audioUrl: '/first.mp3' },
  { id: 'second', title: '夜色无瑕纯歌版', audioUrl: '/second.mp3' },
]
const markdown = '**歌单：**\n1. **夜色无瑕纯歌版**\n2. 未收录的歌曲\n## 其他说明'

it('旧歌单宽松匹配到第一个有音源的版本，未收录曲目保留原名', () => {
  expect(eventTracks({ markdown }, songs)).toEqual([
    { title: '夜色无瑕纯歌版', song: songs[1] },
    { title: '未收录的歌曲', song: undefined },
  ])
})

it('后台明确选择或清空曲目后以手动配置为准', () => {
  expect(eventTracks({ markdown, songIds: ['second'] }, songs)[0].song.id).toBe('second')
  expect(eventTracks({ markdown, songIds: [] }, songs)).toEqual([])
})

it('只按曲名匹配，跳过无音源或已删除版本，保留曲库顺序', () => {
  const first = { title: '烟雨旧谣（剑网三·七秀同人曲）', audioUrl: '/first.mp3' }
  const lookup = songLookup([
    { title: '另一个标题', artist: '烟雨旧谣', audioUrl: '/other.mp3' },
    { title: '烟雨旧谣', audioUrl: ' ' },
    { ...first, deletedAt: '2026-01-01' },
    first,
    { title: '烟雨旧谣', audioUrl: '/second.mp3' },
  ])
  expect(lookup('《烟雨旧谣》')).toBe(first)
  expect(lookup('烟雨')).toBe(first)
  expect(lookup('《》')).toBeUndefined()
})

it('歌单前后保留正文，旧曲名错字只影响查找', () => {
  const song = { title: '轮回之境', audioUrl: '/track.mp3' }
  const body = '演出介绍\n## 现场曲目\n\n- **轮回纸境**\n\n[查看返图](/photos)'
  expect(splitSetlist(body, [song])).toEqual({
    before: '演出介绍\n## 现场曲目',
    tracks: [{ title: '轮回纸境', song }],
    after: '[查看返图](/photos)',
  })
})
