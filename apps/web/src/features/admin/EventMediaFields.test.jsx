import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { ContentManagementPage } from './ContentManagementPage'
import { contentApi } from '../../lib/api'
import { uploadFile } from './uploadApi'
import { useAuth } from '../auth/AuthContext'

vi.mock('./uploadApi', () => ({ uploadFile: vi.fn() }))
vi.mock('../../lib/api', () => ({ contentApi: {
  getAdminContent: vi.fn(), lock: vi.fn(), unlock: vi.fn(), saveContent: vi.fn(), getVersion: vi.fn(), getVersions: vi.fn(),
} }))
vi.mock('../auth/AuthContext', () => ({ useAuth: vi.fn() }))

const module = { type: 'event', key: 'events', scope: 'text', label: '演出管理' }
const event = {
  id: 'event-1', title: '旧演出', markdown: '## 现场曲目\n- 第一首', performers: '嘉宾甲',
  images: [{ id: 'photo-1', url: '/uploads/images/a.png', description: '返场' }],
  songIds: ['song-a'], videoIds: ['video-a'],
}
const songs = [
  { id: 'song-a', title: '第一首', artist: '甲' },
  { id: 'song-b', title: '第二首', artist: '乙' },
  { id: 'deleted', title: '已删曲目', deletedAt: '2026-11-01' },
]
const videos = [{ id: 'video-a', title: '演出实录', bvid: 'BV1yt411q7cf' }]

beforeEach(() => {
  vi.resetAllMocks()
  useAuth.mockReturnValue({ can: () => true })
  contentApi.getAdminContent.mockResolvedValue({ songs, videos, events: [event] })
  contentApi.lock.mockResolvedValue({})
  contentApi.unlock.mockResolvedValue({})
  contentApi.saveContent.mockResolvedValue({})
})
afterEach(cleanup)

async function openEditor(button) {
  render(<ContentManagementPage module={module} />)
  await screen.findByText('旧演出')
  fireEvent.click(screen.getByRole('button', { name: button }))
  await screen.findByRole('button', { name: '保存并生成版本' })
}

function change(label, value) {
  fireEvent.change(screen.getByLabelText(label), { target: { value } })
}

async function save() {
  fireEvent.click(screen.getByRole('button', { name: '保存并生成版本' }))
  await waitFor(() => expect(contentApi.saveContent).toHaveBeenCalledOnce())
  return contentApi.saveContent.mock.calls[0][2]
}

it('新增演出，可搜索、排序并保存关联歌曲和视频，排除已删除作品', async () => {
  await openEditor('新增演出')
  change('演出名称', '新演出')
  change('参与人物', '嘉宾甲、嘉宾乙')
  change(/购票链接/, 'https://example.com/ticket')
  expect(screen.queryByRole('option', { name: '已删曲目' })).toBeNull()
  change('搜索歌曲', '乙')
  expect(screen.queryByRole('option', { name: /第一首/ })).toBeNull()
  change('添加歌曲', 'song-b')
  change('添加歌曲', 'song-a')
  fireEvent.click(screen.getByRole('button', { name: '上移歌曲 第一首' }))
  change('添加视频', 'video-a')
  expect(await save()).toMatchObject({
    title: '新演出', performers: '嘉宾甲、嘉宾乙', ticketUrl: 'https://example.com/ticket',
    songIds: ['song-a', 'song-b'], videoIds: ['video-a'],
  })
})

it('上传返图期间保留编辑，允许改说明、调整顺序和移除媒体，保留原 Markdown 歌单', async () => {
  await openEditor('编辑 旧演出')
  let complete
  uploadFile.mockImplementationOnce(() => new Promise((resolve) => { complete = resolve }))
    .mockResolvedValueOnce({ url: '/uploads/images/c.png' })
  const files = ['b.png', 'c.png'].map((name) => new File(['fixture'], name))
  fireEvent.drop(screen.getByRole('group', { name: '批量上传演出返图' }), { dataTransfer: { files } })
  expect(screen.getByRole('button', { name: '等待处理完成…' }).disabled).toBe(true)
  change('参与人物', '嘉宾乙')
  await act(async () => complete({ url: '/uploads/images/b.png' }))
  change('返图 2 说明', '开场')
  fireEvent.click(screen.getByRole('button', { name: '上移返图 2' }))
  fireEvent.click(screen.getByRole('button', { name: '移除返图 3' }))
  fireEvent.click(screen.getByRole('button', { name: '移除视频 演出实录' }))
  expect(await save()).toMatchObject({
    markdown: event.markdown, performers: '嘉宾乙', songIds: ['song-a'], videoIds: [],
    images: [{ url: '/uploads/images/b.png', description: '开场' }, ...event.images],
  })
})

it('只有文字权限时保留关联 ID 和原返图，同时限制图片修改', async () => {
  useAuth.mockReturnValue({ can: (permission) => permission.startsWith('text.') })
  contentApi.getAdminContent.mockResolvedValue({ events: [event] })
  await openEditor('编辑 旧演出')
  expect(screen.queryByLabelText('选择演出返图')).toBeNull()
  expect(screen.getByLabelText('返图 1 说明').disabled).toBe(true)
  change('城市', '杭州')
  expect(await save()).toMatchObject({ ...event, city: '杭州' })
})

it('购票链接拒绝非网页协议，可以清空', async () => {
  await openEditor('编辑 旧演出')
  change(/购票链接/, 'mailto:test@example.com')
  fireEvent.click(screen.getByRole('button', { name: '保存并生成版本' }))
  expect(screen.getByRole('alert').textContent).toContain('购票链接')
  expect(contentApi.saveContent).not.toHaveBeenCalled()
  change(/购票链接/, '')
  expect((await save()).ticketUrl).toBe('')
})

it('历史版本只读预览显示关联名称和照片说明', async () => {
  contentApi.getVersions.mockResolvedValue({ items: [{ id: 'version-1', versionNo: '1.0' }] })
  contentApi.getVersion.mockResolvedValue({ item: event })
  render(<ContentManagementPage module={module} />)
  fireEvent.click(await screen.findByRole('button', { name: '历史版本' }))
  fireEvent.click(await screen.findByRole('button', { name: '预览' }))
  expect((await screen.findByLabelText('参与人物')).disabled).toBe(true)
  expect(screen.getByLabelText('返图 1 说明').value).toBe('返场')
  expect(screen.getByLabelText('已关联的歌曲').textContent).toContain('第一首')
  expect(screen.getByLabelText('已关联的视频').textContent).toContain('演出实录')
  expect(screen.queryByRole('button', { name: /移除/ })).toBeNull()
})
