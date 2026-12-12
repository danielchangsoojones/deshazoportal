import type { ExternalInspectionReportQuoteImportResult } from './jobsQuoting'

type ImportRow = ExternalInspectionReportQuoteImportResult['results'][number]

export function getInspectionImportNotice(row: ImportRow) {
  const id = Number(row.workOrderId)
  const workOrderId = Number.isSafeInteger(id) && id > 0 ? id : null
  const label = row.jobNumber ? `Job ${row.jobNumber}` : workOrderId ? `Work order ${workOrderId}` : 'This job'
  const created = row.createdOrUpdated ?? 0
  const existing = row.existingQuoteItems?.length ?? 0

  if (row.error) {
    if (!workOrderId && /cannot find a matching job number/i.test(row.error)) {
      const dNumber = row.jobNumber?.trim().toUpperCase().replace(/\s+/g, '')
      if (dNumber && /^D\d{6}$/.test(dNumber)) {
        return {
          text: `${dNumber} is a D-number. Use Create New → Create with D Number.`,
          workOrderId,
        }
      }
      const subject = row.jobNumber ? `job ${row.jobNumber}` : 'this job'
      return { text: `No synced inspection report was found for ${subject}.`, workOrderId }
    }
    const reason = /statement timeout/i.test(row.error)
      ? 'The database took too long to respond.'
      : row.error
    return { text: `${label} could not be imported. ${reason}`, workOrderId }
  }

  if (created || existing) {
    const parts = []
    if (created) parts.push(`${created} new quote ${created === 1 ? 'item' : 'items'}`)
    if (existing) parts.push(`${existing} existing quote ${existing === 1 ? 'item' : 'items'}`)
    return { text: `${label} has ${parts.join(' and ')}.`, workOrderId: null }
  }

  if (row.sourceReportCount === 0) {
    return { text: `${label} has no crane inspections recorded yet.`, workOrderId }
  }
  if (row.sourceReportCount && row.quoteableReportCount === 0 && row.skippedNoQuoteItemsCount === row.sourceReportCount) {
    return { text: `${label} has no recorded repair or safety findings.`, workOrderId }
  }
  return { text: `${label} has no items available to quote.`, workOrderId }
}
