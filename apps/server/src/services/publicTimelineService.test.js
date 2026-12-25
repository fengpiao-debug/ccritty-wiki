import test from 'node:test'
import assert from 'node:assert/strict'
import { publicTimelinePage } from './publicTimelineService.js'

test('演出筛选后先按状态分组，再排序分页，已取消始终在最后', () => {
  const events = [
    { id: 'later', status: 'cancelled', startsAt: '2027-01-02' },
    { id: 'earlier', status: 'cancelled', startsAt: '2020-01-01' },
    { id: 'pending', status: 'pending' },
    { id: 'normal', status: 'ended', startsAt: '2025-01-01' },
    { id: 'undated', status: 'upcoming' },
  ].map((event) => ({ ...event, tags: ['现场'] }))
  for (const sort of ['asc', 'desc']) {
    const page = (offset) => publicTimelinePage(events, 'events', { sort, offset, limit: 3, tag: '现场' })
    const first = page(0)
    assert.deepEqual(first.entries.map(({ item }) => item.id), ['pending', 'normal', 'undated'])
    assert.deepEqual(page(first.nextOffset).entries.map(({ item }) => item.id),
      sort === 'asc' ? ['earlier', 'later'] : ['later', 'earlier'])
  }
})
