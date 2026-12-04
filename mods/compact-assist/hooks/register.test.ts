import { expect, test } from 'claude-code/testing'

import { noticeOf, parseThreshold } from './register'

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
