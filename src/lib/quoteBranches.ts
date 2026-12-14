export function normalizeQuoteBranchCode(code: string) {
  return /^\d{1,3}$/.test(code) ? code.padStart(3, '0') : code
}

export function withQuoteBranchHeader<T extends Record<string, string>>(
  report: T,
  branchCode: string | null,
): T {
  const branchLabel = (report.branch ?? '').replace(/^deshazo branch:\s*/i, '').trim()
  if (!branchCode || (branchLabel && !/^[–—-]+$/.test(branchLabel))) return report

  return { ...report, branch: `DESHAZO Branch: ${branchCode}` }
}
