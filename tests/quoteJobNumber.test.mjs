import assert from 'node:assert/strict'
import test from 'node:test'
import { resolveQuoteJobNumber } from '../src/lib/quoteJobNumber.ts'

test('uses the import job number when the saved quote contains a placeholder', () => {
  assert.equal(resolveQuoteJobNumber('---', '0270282'), '0270282')
  assert.equal(resolveQuoteJobNumber(' Job #: --- ', { value: '0270282' }), '0270282')
})

test('preserves a valid saved job number and leaves a genuinely missing job number blank', () => {
  assert.equal(resolveQuoteJobNumber('Job #: 0001234', '0270282'), '0001234')
  assert.equal(resolveQuoteJobNumber(null, { value: '---' }), '')
})
