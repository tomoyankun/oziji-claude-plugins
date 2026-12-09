import { expect, test } from 'claude-code/testing'

import { isFreshMemo, isSettings, MEMO_LIMIT, memoMessage, noticeOf, parseThreshold, samePath, withMemo } from './register'

test('shows no notice under the default 60%', () => {
  expect(noticeOf(59)).toBeUndefined()
})

test('asks for a memo and /compact from 60%', () => {
  expect(noticeOf(60)).toBe('context 60%:')
})

test('uses the given threshold', () => {
  expect(noticeOf(50, 50)).toBe('context 50%:')
  expect(noticeOf(49, 50)).toBeUndefined()
})

test('parses an integer from 1 to 100', () => {
  expect(parseThreshold('50')).toBe(50)
  expect(parseThreshold(' 50% ')).toBe(50)
  expect(parseThreshold('50 %')).toBe(50)
  expect(parseThreshold('５０％')).toBe(50)
  expect(parseThreshold('0')).toBeUndefined()
  expect(parseThreshold('101')).toBeUndefined()
  expect(parseThreshold('abc')).toBeUndefined()
  expect(parseThreshold('')).toBeUndefined()
})

test('hides the notice while the threshold is not loaded (0)', () => {
  expect(noticeOf(99, 0)).toBeUndefined()
})

test('accepts only a JSON object as settings', () => {
  expect(isSettings({ threshold: 50 })).toBe(true)
  expect(isSettings([50])).toBe(false)
  expect(isSettings(null)).toBe(false)
  expect(isSettings(50)).toBe(false)
})

test('uses a memo only when it has text and changed after the request', () => {
  expect(isFreshMemo('## Decisions', 100, 200, 200)).toBe(true)
  expect(isFreshMemo('## Decisions', 200, 200, 200)).toBe(false)
  expect(isFreshMemo('  \n', 100, 200, 200)).toBe(false)
  expect(isFreshMemo('## Decisions', 0, 0, 0)).toBe(false)
})

test('ignores a memo that another session wrote', () => {
  expect(isFreshMemo('## Decisions', 100, 300, 200)).toBe(false)
  expect(isFreshMemo('## Decisions', 100, 300, 0)).toBe(false)
})

test('puts the memo right after the summary', () => {
  const memo = memoMessage('/m.md', 'memo')
  const summary = { role: 'user' as const, text: 'summary', toolUses: [] }
  const kept = { role: 'user' as const, text: 'fix the test', toolUses: [] }

  expect(withMemo([summary, kept], memo)).toEqual([summary, memo, kept])
  expect(withMemo([], memo)).toEqual([memo])
})

test('cuts a memo longer than the limit', () => {
  const message = memoMessage('/m.md', 'x'.repeat(MEMO_LIMIT + 10))

  expect(message.text).toContain(`cut at ${MEMO_LIMIT} characters`)
  expect(message.text).not.toContain('x'.repeat(MEMO_LIMIT + 1))
})

test('builds the memo message as a user message with the memo text', () => {
  const message = memoMessage('/home/a/.claude/compact-memo.md', '\n## Decisions\n- x\n')

  expect(message.role).toBe('user')
  expect(message.toolUses).toEqual([])
  expect(message.text).toContain('/home/a/.claude/compact-memo.md')
  expect(message.text.endsWith('## Decisions\n- x')).toBe(true)
})

test('compares Windows paths without separator or case differences', () => {
  expect(samePath('C:\\Users\\x/.claude/compact-memo.md', 'c:/users/X/.claude/compact-memo.md')).toBe(true)
  expect(samePath('/home/a/.claude/compact-memo.md', '/home/a/.claude/compact-memo.md')).toBe(true)
  expect(samePath('/home/a/.claude/compact-memo.md', '/home/A/.claude/compact-memo.md')).toBe(false)
  expect(samePath('/home/a/.claude/compact-memo.md', '/home/a/.claude/other.md')).toBe(false)
})
