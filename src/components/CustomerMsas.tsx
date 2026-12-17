import { useEffect, useState } from 'react'
import { canAccessDeshazoMsas, getCustomerMsas, getMsaDownloadUrl, type DeshazoMsa } from '../lib/deshazoMsas'

export default function CustomerMsas({ customerNumber, compact = false }: {
  customerNumber: string
  compact?: boolean
}) {
  const [agreements, setAgreements] = useState<DeshazoMsa[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [denied, setDenied] = useState(false)
  const [downloadError, setDownloadError] = useState('')
  const [downloading, setDownloading] = useState(false)

  useEffect(() => {
    let cancelled = false

    async function load() {
      try {
        const allowed = await canAccessDeshazoMsas()
        const rows = allowed ? await getCustomerMsas(customerNumber) : []
        if (!cancelled) {
          setAgreements(rows)
          setDenied(!allowed)
        }
      } catch {
        if (!cancelled) setError('Could not load customer agreements.')
      } finally {
        if (!cancelled) setLoading(false)
      }
    }

    void load()
    return () => { cancelled = true }
  }, [customerNumber])

  async function download(agreement: DeshazoMsa) {
    setDownloading(true)
    setDownloadError('')
    try {
      const url = await getMsaDownloadUrl(agreement)
      const link = document.createElement('a')
      link.href = url
      link.click()
    } catch {
      setDownloadError('Could not download the agreement. Try again.')
    } finally {
      setDownloading(false)
    }
  }

  if (compact && !error && !agreements.length) return null
  if (denied) return compact ? null : <p className="text-sm">Your account does not have access to customer MSAs.</p>

  return (
    <section aria-label="Master Service Agreements" className="rounded-md border border-[#d3dbea] bg-white p-4 text-[13px] text-[var(--deshazo-text)]">
      <h2 className="font-bold">Master Service Agreements</h2>
      {loading && <p role="status" className="mt-2">Loading agreements…</p>}
      {error && <p role="alert" className="mt-2 text-red-700">{error}</p>}
      {downloadError && <p role="alert" className="mt-2 text-red-700">{downloadError}</p>}
      {!loading && !error && !agreements.length && <p className="mt-2 text-slate-600">No agreements on file.</p>}
      <ul className="mt-2 divide-y divide-[#e2e8f2]">
        {agreements.map((agreement) => (
          <li key={agreement.path} className="flex flex-wrap items-center justify-between gap-2 py-2">
            <span className="break-all">{agreement.name}</span>
            <button type="button" disabled={downloading} onClick={() => void download(agreement)}
              aria-label={`Download ${agreement.name}`} className="font-semibold text-[var(--deshazo-blue)] underline disabled:opacity-50">
              Download PDF
            </button>
          </li>
        ))}
      </ul>
    </section>
  )
}
