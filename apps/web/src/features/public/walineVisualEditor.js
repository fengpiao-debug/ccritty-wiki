import { guestbookEmojiMap } from '@artist-wiki/markdown'

const mediaPattern = /:weibo_[a-z_]+:|!\[[^\]\r\n]*\]\((blob:[^)\s]+)\)/g

export function mountWalineVisualEditor(textarea, files) {
  const editor = document.createElement('div')
  editor.className = 'guestbook-visual-editor'
  editor.setAttribute('contenteditable', 'true')
  editor.setAttribute('role', 'textbox')
  editor.setAttribute('aria-label', '留言内容')
  editor.setAttribute('aria-multiline', 'true')
  editor.setAttribute('data-placeholder', textarea.placeholder)
  textarea.before(editor)
  textarea.hidden = true
  textarea.tabIndex = -1
  textarea.setAttribute('aria-hidden', 'true')
  textarea.removeAttribute('aria-label')

  const prototype = HTMLTextAreaElement.prototype
  const descriptors = Object.fromEntries(['value', 'selectionStart', 'selectionEnd'].map(key => [key, Object.getOwnPropertyDescriptor(prototype, key)]))
  const listeners = new AbortController()
  let disposed = false
  let changing = false
  let focused = false
  let cursor = { start: 0, end: 0 }
  let history = [{ source: textarea.value, ...cursor }]
  let historyIndex = 0

  function media(token) {
    const emoji = guestbookEmojiMap[token.slice(1, -1)]
    if (emoji) return { src: emoji, kind: 'emoji', alt: token.slice(1, -1) }
    const match = /^!\[([^\]\r\n]*)\]\((blob:[^)\s]+)\)$/.exec(token)
    const file = match && files.get(match[2])
    return file ? { src: file.url, kind: file.kind, alt: match[1] || '留言图片' } : null
  }

  function sourceOf(root) {
    if (root.nodeType === Node.TEXT_NODE) return root.textContent
    if (root.nodeName === 'IMG') {
      const token = root.getAttribute('data-guestbook-token') || ''
      return media(token)?.src === root.getAttribute('src') ? token : ''
    }
    if (root.nodeName === 'BR') return root.hasAttribute('data-editor-tail') ? '' : '\n'
    let source = ''
    for (const child of root.childNodes) {
      const block = /^(DIV|P|LI)$/.test(child.nodeName)
      if (block && source && !source.endsWith('\n')) source += '\n'
      source += sourceOf(child)
      if (block && child.nextSibling && !source.endsWith('\n')) source += '\n'
    }
    return source
  }

  function readCursor() {
    const selection = window.getSelection()
    if (!selection?.rangeCount) return cursor
    const range = selection.getRangeAt(0)
    if (!editor.contains(range.commonAncestorContainer)) return cursor
    const prefix = document.createRange()
    prefix.selectNodeContents(editor)
    prefix.setEnd(range.startContainer, range.startOffset)
    const start = sourceOf(prefix.cloneContents()).length
    prefix.setEnd(range.endContainer, range.endOffset)
    return { start, end: sourceOf(prefix.cloneContents()).length }
  }

  function boundary(offset) {
    const walker = document.createTreeWalker(editor, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT)
    let remaining = offset
    let node
    while ((node = walker.nextNode())) {
      const leaf = node.nodeType === Node.TEXT_NODE || node.nodeName === 'IMG' || node.nodeName === 'BR'
      if (!leaf) continue
      const length = sourceOf(node).length
      if (remaining <= length) {
        if (node.nodeType === Node.TEXT_NODE) return [node, remaining]
        const index = Array.from(node.parentNode.childNodes).indexOf(node)
        return [node.parentNode, index + (remaining > 0 ? 1 : 0)]
      }
      remaining -= length
    }
    return [editor, editor.childNodes.length]
  }

  function restoreCursor() {
    if (!focused || disposed) return
    editor.focus({ preventScroll: true })
    const range = document.createRange()
    range.setStart(...boundary(cursor.start))
    range.setEnd(...boundary(cursor.end))
    const selection = window.getSelection()
    selection.removeAllRanges()
    selection.addRange(range)
  }

  function paint(source) {
    const fragment = document.createDocumentFragment()
    let end = 0
    for (const match of source.matchAll(mediaPattern)) {
      const asset = media(match[0])
      if (!asset) continue
      fragment.append(document.createTextNode(source.slice(end, match.index)))
      const image = document.createElement('img')
      image.src = asset.src
      image.alt = asset.alt
      image.className = asset.kind === 'emoji' ? 'wl-emoji' : 'guestbook-editor-image'
      image.contentEditable = 'false'
      image.draggable = false
      image.setAttribute('data-guestbook-token', match[0])
      fragment.append(image)
      end = match.index + match[0].length
    }
    fragment.append(document.createTextNode(source.slice(end)))
    if (source.endsWith('\n')) {
      const tail = document.createElement('br')
      tail.setAttribute('data-editor-tail', '')
      fragment.append(tail)
    }
    editor.replaceChildren(fragment)
    editor.toggleAttribute('data-empty', !source)
    restoreCursor()
  }

  function remember(source) {
    if (history[historyIndex].source === source) return
    history = history.slice(0, historyIndex + 1)
    history.push({ source, ...cursor })
    if (history.length > 100) history.shift()
    historyIndex = history.length - 1
  }

  function synchronize(source) {
    changing = true
    descriptors.value.set.call(textarea, source)
    textarea.dispatchEvent(new Event('input', { bubbles: true }))
    changing = false
  }

  function insert(source) {
    cursor = readCursor()
    history[historyIndex] = { ...history[historyIndex], ...cursor }
    const current = sourceOf(editor)
    const next = current.slice(0, cursor.start) + source + current.slice(cursor.end)
    cursor = { start: cursor.start + source.length, end: cursor.start + source.length }
    focused = true
    remember(next)
    paint(next)
    synchronize(next)
  }

  function travel(direction) {
    const next = historyIndex + direction
    if (!history[next]) return
    historyIndex = next
    const entry = history[historyIndex]
    cursor = { start: entry.start, end: entry.end }
    focused = true
    paint(entry.source)
    synchronize(entry.source)
  }

  function listen(target, event, callback) {
    target.addEventListener(event, callback, { signal: listeners.signal })
  }

  Object.defineProperty(textarea, 'value', {
    configurable: true,
    get() { return descriptors.value.get.call(textarea) },
    set(value) {
      descriptors.value.set.call(textarea, value)
      if (changing) return
      const source = textarea.value
      if (!source) { cursor = { start: 0, end: 0 }; history = [{ source, ...cursor }]; historyIndex = 0 }
      else remember(source)
      paint(source)
    },
  })
  for (const [key, position] of [['selectionStart', 'start'], ['selectionEnd', 'end']]) {
    Object.defineProperty(textarea, key, {
      configurable: true,
      get() { return cursor[position] },
      set(value) {
        cursor[position] = Number(value)
        descriptors[key].set.call(textarea, value)
        queueMicrotask(restoreCursor)
      },
    })
  }
  textarea.focus = () => { focused = true; queueMicrotask(restoreCursor) }

  listen(document, 'selectionchange', () => {
    if (document.activeElement !== editor) return
    cursor = readCursor()
    history[historyIndex] = { ...history[historyIndex], ...cursor }
  })
  listen(editor, 'focus', () => { focused = true })
  listen(editor, 'blur', () => { cursor = readCursor(); focused = false })
  listen(editor, 'input', () => {
    cursor = readCursor()
    const source = sourceOf(editor)
    remember(source)
    editor.toggleAttribute('data-empty', !source)
    synchronize(source)
  })
  listen(editor, 'beforeinput', event => {
    if (!['historyUndo', 'historyRedo'].includes(event.inputType)) return
    event.preventDefault()
    travel(event.inputType === 'historyUndo' ? -1 : 1)
  })
  listen(editor, 'keydown', event => {
    if (event.isComposing) return
    if ((event.ctrlKey || event.metaKey) && ['z', 'y'].includes(event.key.toLowerCase())) {
      event.preventDefault()
      travel(event.shiftKey || event.key.toLowerCase() === 'y' ? 1 : -1)
    } else if (event.key === 'Enter' && !(event.ctrlKey || event.metaKey)) {
      event.preventDefault()
      insert('\n')
    } else if (event.key === 'Enter') {
      event.preventDefault()
      textarea.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', ctrlKey: event.ctrlKey, metaKey: event.metaKey, bubbles: true }))
    }
  })
  for (const type of ['paste', 'drop']) {
    listen(editor, type, event => {
      event.preventDefault()
      const transfer = type === 'paste' ? event.clipboardData : event.dataTransfer
      if (!transfer) return
      if (Array.from(transfer.items || []).some(item => item.kind === 'file')) {
        const forwarded = new Event(type, { bubbles: true, cancelable: true })
        Object.defineProperty(forwarded, type === 'paste' ? 'clipboardData' : 'dataTransfer', { value: transfer })
        textarea.dispatchEvent(forwarded)
      } else insert(transfer.getData('text/plain').replace(/\r\n?/g, '\n'))
    })
  }
  listen(editor, 'dragover', event => event.preventDefault())
  for (const type of ['copy', 'cut']) {
    listen(editor, type, event => {
      if (!event.clipboardData) return
      event.preventDefault()
      const selection = readCursor()
      event.clipboardData.setData('text/plain', sourceOf(editor).slice(selection.start, selection.end))
      if (type === 'cut') insert('')
    })
  }
  paint(textarea.value)

  return () => {
    disposed = true
    listeners.abort()
    for (const key of ['value', 'selectionStart', 'selectionEnd', 'focus']) delete textarea[key]
    editor.remove()
    textarea.hidden = false
    textarea.removeAttribute('aria-hidden')
    textarea.removeAttribute('tabindex')
  }
}
