export function normalizeQuoteBranchCode(code: string) {
  return /^\d{1,3}$/.test(code) ? code.padStart(3, '0') : code
}
