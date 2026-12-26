import { afterEach, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { contentApi } from '../../lib/api'
import { LatestNotes } from './LatestNotes'

vi.mock('../../lib/api', () => ({ contentApi: { getLatest: vi.fn() } }))

const content = {
  news: [5, 3, 1].map((n) => ({ id: n, title: `歌曲${n}`, publishedAt: `2026-02-0${n}`, newsKind: '新歌发布' })),
  events: [6, 4, 2].map((n) => ({ id: n, title: `演出${n}`, startsAt: `2026-02-0${n}` })),
}
const titles = () => [...document.querySelectorAll('.latest-item:not([aria-hidden]) strong')].map((node) => node.textContent)
const tick = (ms) => act(async () => { await vi.advanceTimersByTimeAsync(ms) })

afterEach(() => {
  cleanup()
  vi.useRealTimers()
  vi.resetAllMocks()
})

it('近讯按日期混排，悬停暂停，移出续播，可循环回到最新一条', async () => {
  vi.useFakeTimers()
  render(<MemoryRouter><LatestNotes content={content} /></MemoryRouter>)
  const section = screen.getByRole('region', { name: '近讯' })
  expect(titles()).toEqual(['演出6', '歌曲5', '演出4'])
  await tick(4000)
  expect(titles()).toEqual(['歌曲5', '演出4', '歌曲3'])
  fireEvent.pointerEnter(section, { pointerType: 'mouse' })
  await tick(8000)
  expect(titles()).toEqual(['歌曲5', '演出4', '歌曲3'])
  fireEvent.pointerLeave(section, { pointerType: 'mouse' })
  for (let n = 0; n < 4; n++) await tick(4000)
  expect(titles()).toEqual(['歌曲1', '演出6', '歌曲5'])
  await tick(4000)
  expect(titles()).toEqual(['演出6', '歌曲5', '演出4'])
})

it('新内容到达时从最新一条开始，刷新失败仍能阅读', async () => {
  vi.useFakeTimers()
  contentApi.getLatest.mockResolvedValueOnce({
    news: [{ id: 'new', title: '刚发布', publishedAt: '2026-02-07', newsKind: '新歌发布' }],
    events: content.events,
  }).mockRejectedValueOnce(new Error('离线'))
  render(<MemoryRouter><LatestNotes content={content} /></MemoryRouter>)
  fireEvent.click(screen.getByRole('button', { name: '下一条近讯' }))
  expect(titles()[0]).toBe('歌曲5')
  await tick(60_000)
  expect(titles()).toEqual(['刚发布', '演出6', '演出4'])
  fireEvent.click(screen.getByRole('button', { name: '暂停轮播' }))
  await tick(60_000)
  expect(titles()).toEqual(['刚发布', '演出6', '演出4'])
})
