import { afterEach, beforeEach, expect, it } from 'vitest'
import { fireEvent } from '@testing-library/react'
import { mountWalineVisualEditor } from './walineVisualEditor'

let textarea
let editor
let dispose
let files
beforeEach(() => {
  textarea = document.createElement('textarea')
  textarea.placeholder = '请留言'
  document.body.append(textarea)
  files = new Map([['blob:http://localhost/photo', { url: 'blob:http://localhost/photo', kind: 'image' }]])
  dispose = mountWalineVisualEditor(textarea, files)
  editor = document.querySelector('[role="textbox"]')
})
afterEach(() => { dispose(); textarea.remove(); window.getSelection().removeAllRanges() })

function caret(node, offset) {
  editor.focus()
  const range = document.createRange()
  range.setStart(node, offset)
  range.collapse(true)
  window.getSelection().removeAllRanges()
  window.getSelection().addRange(range)
  document.dispatchEvent(new Event('selectionchange'))
}

it('renders only known emoji and staged images without executing HTML', () => {
  textarea.value = '你好:weibo_smile: ![图片](blob:http://localhost/photo) <img src=x onerror=alert(1)> ![外链](https://example.com/x.png)'
  expect(editor.querySelectorAll('img')).toHaveLength(2)
  expect(editor.textContent).not.toContain(':weibo_smile:')
  expect(editor.querySelector('[onerror]')).toBeNull()
  expect(editor.textContent).toContain('<img src=x onerror=alert(1)>')
  expect(textarea.hidden).toBe(true)
})

it('maps positions around media to the source and keeps insertion, undo and redo intact', () => {
  textarea.value = '前:weibo_smile:后'
  caret(editor, 2)
  expect(textarea.selectionStart).toBe('前:weibo_smile:'.length)
  fireEvent.paste(editor, { clipboardData: { items: [], getData: () => '中' } })
  expect(textarea.value).toBe('前:weibo_smile:中后')
  fireEvent.keyDown(editor, { key: 'z', ctrlKey: true })
  expect(textarea.value).toBe('前:weibo_smile:后')
  fireEvent.keyDown(editor, { key: 'z', ctrlKey: true, shiftKey: true })
  expect(textarea.value).toBe('前:weibo_smile:中后')
})

it('removes selected image tokens and supports restoring the image before submission', () => {
  textarea.value = '![图片](blob:http://localhost/photo)'
  editor.querySelector('img').remove()
  fireEvent.input(editor)
  expect(textarea.value).toBe('')
  fireEvent.keyDown(editor, { key: 'z', metaKey: true })
  expect(editor.querySelector('img').src).toBe('blob:http://localhost/photo')
  expect(textarea.value).toBe('![图片](blob:http://localhost/photo)')
})

it('preserves pasted plain text and line breaks without inserting clipboard HTML', () => {
  caret(editor, 0)
  fireEvent.paste(editor, { clipboardData: { items: [], getData: type => type === 'text/plain' ? '第一行\r\n第二行<script>x</script>' : '<img src=x onerror=alert(1)>' } })
  expect(editor.querySelector('script, img')).toBeNull()
  expect(textarea.value).toBe('第一行\n第二行<script>x</script>')
  fireEvent.keyDown(editor, { key: 'Enter' })
  expect(textarea.value).toBe('第一行\n第二行<script>x</script>\n')
})

it('forwards file paste and drop to the existing upload pipeline', () => {
  for (const type of ['paste', 'drop']) {
    const transfer = { items: [{ kind: 'file' }] }
    let received
    textarea.addEventListener(type, event => { received = event.clipboardData || event.dataTransfer }, { once: true })
    fireEvent[type](editor, { [type === 'paste' ? 'clipboardData' : 'dataTransfer']: transfer })
    expect(received).toBe(transfer)
  }
})

it('clears history after a successful submission and restores native descriptors on disposal', () => {
  textarea.value = ':weibo_smile:'
  textarea.value = ''
  fireEvent.keyDown(editor, { key: 'z', ctrlKey: true })
  expect(editor.querySelector('img')).toBeNull()
  dispose()
  expect(Object.hasOwn(textarea, 'value')).toBe(false)
  expect(textarea.hidden).toBe(false)
})
