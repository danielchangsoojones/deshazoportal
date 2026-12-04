export function normalizeQuoteJobNumber(value: unknown): string {
  const field = value && typeof value === 'object' && 'value' in value ? value.value : value
  if (typeof field !== 'string' && typeof field !== 'number') return ''

  const jobNumber = String(field).trim().replace(/^job\s*#?\s*:\s*/i, '').replace(/^#\s*/, '').trim()
  return /^-+$/.test(jobNumber) ? '' : jobNumber
}

export function resolveQuoteJobNumber(saved: unknown, extracted: unknown): string {
  return normalizeQuoteJobNumber(saved) || normalizeQuoteJobNumber(extracted)
}
