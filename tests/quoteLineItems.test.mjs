import assert from 'node:assert/strict'
import test from 'node:test'
import { deleteQuoteCostLine, getActiveQuoteTemplateLines, updateQuoteCostLine } from '../src/lib/quoteLineItems.ts'

test('deleted Periodic Inspection rows stay absent when saved template sections are rebuilt', () => {
  const definitions = [{ field: 'assets' }, { field: 'travelTime' }, { field: 'rental' }]
  const section = {
    id: 'inspection-periodic-inspections',
    lineItems: [
      { id: 'periodic-inspections-assets' },
      { id: 'periodic-inspections-travelTime' },
    ],
  }

  const deleted = deleteQuoteCostLine(section, 'periodic-inspections-travelTime', 'travelTime')
  const reopened = JSON.parse(JSON.stringify(deleted))

  assert.deepEqual(reopened.lineItems, [{ id: 'periodic-inspections-assets' }])
  assert.deepEqual(getActiveQuoteTemplateLines(definitions, reopened.deletedTemplateFields), [
    { field: 'assets' },
    { field: 'rental' },
  ])
  assert.deepEqual(getActiveQuoteTemplateLines(definitions), definitions)
})

test('deleting a standard quote row leaves the other rows intact', () => {
  const section = { id: 'estimate-parts', lineItems: [{ id: 'bearing' }, { id: 'gasket' }] }
  assert.deepEqual(deleteQuoteCostLine(section, 'gasket'), {
    id: 'estimate-parts',
    lineItems: [{ id: 'bearing' }],
  })
})

test('editing a generated Travel Time row adds it to saved costs without duplicating it', () => {
  const parts = { id: 'periodic-inspections-parts', internalCost: '40', customerPrice: '80', quantity: '1' }
  const travel = { id: 'periodic-inspections-travelTime', internalCost: '0', customerPrice: '0', quantity: '1' }
  const section = { lineItems: [parts] }

  const edited = { lineItems: updateQuoteCostLine(section, travel, (row) => ({ ...row, internalCost: '50' }), 'travelTime') }
  const saved = JSON.parse(JSON.stringify({
    lineItems: updateQuoteCostLine(edited, travel, (row) => ({ ...row, customerPrice: '55' }), 'travelTime'),
  }))
  assert.equal(saved.lineItems.length, 2)
  assert.equal(saved.lineItems.reduce((sum, row) => sum + Number(row.quantity) * Number(row.internalCost), 0), 90)
  assert.equal(saved.lineItems.reduce((sum, row) => sum + Number(row.quantity) * Number(row.customerPrice), 0), 135)

  const deleted = deleteQuoteCostLine(saved, travel.id, 'travelTime')
  assert.deepEqual(updateQuoteCostLine(deleted, travel, (row) => row, 'travelTime'), [parts])
})
