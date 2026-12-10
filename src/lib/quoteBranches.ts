export function getLocalDemoBranch(email: string | undefined) {
  if (
    import.meta.env.DEV &&
    ['localhost', '127.0.0.1', '[::1]'].includes(window.location.hostname) &&
    email?.trim().toLowerCase() === 'rashmi@blockstampsf.com'
  ) {
    return '028'
  }
  return null
}

export function normalizeQuoteBranchCode(code: string) {
  return /^\d{1,3}$/.test(code) ? code.padStart(3, '0') : code
}

export function getServiceLocationBranchCode(name: string | null) {
  const match = name?.trim().match(/^(?:branch\s+(\d{1,3})|(\d{3}))(?=$|\s|[-–:])/i)
  return match ? normalizeQuoteBranchCode(match[1] ?? match[2]) : null
}
