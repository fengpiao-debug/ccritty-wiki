import { expect, it } from 'vitest'
import { eventTracks } from './eventTracks'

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
