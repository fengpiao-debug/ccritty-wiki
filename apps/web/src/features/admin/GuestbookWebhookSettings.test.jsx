import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { apiRequest } from '../../lib/api'
import { GuestbookWebhookSettings } from './GuestbookWebhookSettings'

vi.mock('../../lib/api', () => ({ apiRequest: vi.fn() }))
const settings = { enabled: false, provider: 'generic', configured: true, destination: 'notify.example', hasSecret: true }
beforeEach(() => { apiRequest.mockReset(); apiRequest.mockResolvedValue({ settings }) })
afterEach(cleanup)

it('shows masked configuration and preserves credentials when toggling notifications', async () => {
  render(<GuestbookWebhookSettings />)
  await screen.findByText(/已配置：notify.example/)
  expect(screen.getByLabelText('Webhook 地址').value).toBe('')
  expect(screen.getByLabelText('签名密钥（选填）').value).toBe('')
  fireEvent.click(screen.getByLabelText('启用新留言通知'))
  expect(screen.getByRole('button', { name: '发送测试通知' }).disabled).toBe(true)
  fireEvent.click(screen.getByRole('button', { name: '保存留言通知' }))
  await screen.findByText('留言通知设置已保存，仅对之后的新留言生效。')
  const call = apiRequest.mock.calls.find(([, options]) => options?.method === 'PUT')
  expect(JSON.parse(call[1].body)).toEqual({ enabled: true, provider: 'generic' })
})

it('saves a new address and provider and clears the sensitive inputs afterward', async () => {
  render(<GuestbookWebhookSettings />)
  await screen.findByLabelText('Webhook 地址')
  fireEvent.change(screen.getByLabelText('接收端类型'), { target: { value: 'feishu' } })
  fireEvent.change(screen.getByLabelText('Webhook 地址'), { target: { value: 'https://notify.example/token' } })
  fireEvent.change(screen.getByLabelText('签名密钥（选填）'), { target: { value: 'new-secret' } })
  fireEvent.click(screen.getByRole('button', { name: '保存留言通知' }))
  await screen.findByText(/留言通知设置已保存/)
  expect(JSON.parse(apiRequest.mock.calls.find(([, options]) => options?.method === 'PUT')[1].body)).toEqual({ enabled: false, provider: 'feishu', url: 'https://notify.example/token', secret: 'new-secret' })
  expect(screen.getByLabelText('Webhook 地址').value).toBe('')
  expect(screen.getByLabelText('签名密钥（选填）').value).toBe('')
})

it('retains draft values after failed saves and supports explicit credential clearing', async () => {
  apiRequest.mockImplementation(async (_path, options) => { if (options?.method === 'PUT') throw new Error('保存失败'); return { settings } })
  render(<GuestbookWebhookSettings />)
  await screen.findByLabelText('Webhook 地址')
  fireEvent.change(screen.getByLabelText('Webhook 地址'), { target: { value: 'https://notify.example/new' } })
  fireEvent.click(screen.getByRole('button', { name: '保存留言通知' }))
  await screen.findByText('保存失败')
  expect(screen.getByLabelText('Webhook 地址').value).toBe('https://notify.example/new')
  fireEvent.click(screen.getByLabelText('清除已保存的 Webhook 地址'))
  fireEvent.click(screen.getByLabelText('清除已保存的签名密钥'))
  fireEvent.click(screen.getByRole('button', { name: '保存留言通知' }))
  await waitFor(() => expect(apiRequest.mock.calls.filter(([, options]) => options?.method === 'PUT')).toHaveLength(2))
  expect(JSON.parse(apiRequest.mock.calls.filter(([, options]) => options?.method === 'PUT').at(-1)[1].body)).toEqual({ enabled: false, provider: 'generic', url: '', secret: '' })
})

it('sends a test only when clicked and displays its outcome', async () => {
  apiRequest.mockImplementation(async (_path, options) => options?.method === 'POST' ? { settings: { ...settings, lastStatus: 'test_sent' }, message: '测试通知已发送，请到接收端确认。' } : { settings })
  render(<GuestbookWebhookSettings />)
  await screen.findByLabelText('Webhook 地址')
  expect(apiRequest.mock.calls.some(([, options]) => options?.method === 'POST')).toBe(false)
  fireEvent.click(screen.getByRole('button', { name: '发送测试通知' }))
  await screen.findByText('测试通知已发送，请到接收端确认。')
  expect(apiRequest).toHaveBeenCalledWith('/admin/guestbook-webhook/test', { method: 'POST' })
})
