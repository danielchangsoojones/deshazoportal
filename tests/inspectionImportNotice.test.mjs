import assert from 'node:assert/strict'
import test from 'node:test'
import { getInspectionImportNotice } from '../src/lib/inspectionImportNotice.ts'

const report = { jobNumber: '0275878', workOrderId: '72450', createdOrUpdated: 0, quoteableReportCount: 0 }

test('an empty scheduled report and an inspected report with no findings have distinct outcomes', () => {
  assert.deepEqual(getInspectionImportNotice({ ...report, sourceReportCount: 0 }), {
    text: 'Job 0275878 has no crane inspections recorded yet.', workOrderId: 72450,
  })
  assert.deepEqual(getInspectionImportNotice({ ...report, sourceReportCount: 2, skippedNoQuoteItemsCount: 2 }), {
    text: 'Job 0275878 has no recorded repair or safety findings.', workOrderId: 72450,
  })
  assert.deepEqual(getInspectionImportNotice({ ...report, sourceReportCount: 2, skippedNoQuoteItemsCount: 1 }), {
    text: 'Job 0275878 has no items available to quote.', workOrderId: 72450,
  })
})

test('a timeout on a known report keeps the original available without claiming it has no issues', () => {
  assert.deepEqual(getInspectionImportNotice({ ...report, error: 'canceling statement due to statement timeout' }), {
    text: 'Job 0275878 could not be imported. The database took too long to respond.', workOrderId: 72450,
  })
})

test('a missing report preserves the entered job number and offers no report link', () => {
  assert.deepEqual(getInspectionImportNotice({ jobNumber: '01AB', error: 'Cannot find a matching job number in the database for 01AB.' }), {
    text: 'No synced inspection report was found for job 01AB.', workOrderId: null,
  })
})

test('a mixed batch links only the matched reports with no quote items or with errors', () => {
  const notices = [
    { ...report, createdOrUpdated: 1, existingQuoteItems: [{}] },
    { ...report, workOrderId: '72451', jobNumber: '0275879', sourceReportCount: 0 },
    { ...report, workOrderId: -1, error: 'Lookup failed.' },
  ].map(getInspectionImportNotice)
  assert.equal(notices[0].text, 'Job 0275878 has 1 new quote item and 1 existing quote item.')
  assert.deepEqual(notices.map((notice) => notice.workOrderId), [null, 72451, null])
})


test('directs D-numbers entered in Job # to the D-number quote option', () => {
  assert.deepEqual(getInspectionImportNotice({
    jobNumber: 'D544225',
    error: 'Cannot find a matching job number in the database for D544225.',
  }), {
    text: 'D544225 is a D-number. Use Create New → Create with D Number.',
    workOrderId: null,
  })
})
