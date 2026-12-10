export function normalizeQuoteBranchCode(code: string) {
  return /^\d{1,3}$/.test(code) ? code.padStart(3, '0') : code
}

export function getServiceLocationBranchCode(name: string | null) {
  const match = name?.trim().match(/^(?:branch\s+(\d{1,3})|(\d{3}))(?=$|\s|[-–:])/i)
  return match ? normalizeQuoteBranchCode(match[1] ?? match[2]) : null
}
