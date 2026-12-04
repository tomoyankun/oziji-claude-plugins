import { expect, test } from 'claude-code/testing'

import { isSettings, noticeOf, parseThreshold } from './register'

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
