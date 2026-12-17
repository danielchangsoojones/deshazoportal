import { useEffect, useState, type FormEvent } from 'react'
import { getDeshazoCustomers, type DeshazoCustomer, type DeshazoCustomersResponse } from '../lib/deshazoCustomers'
import { canAccessDeshazoMsas, uploadCustomerMsa } from '../lib/deshazoMsas'
import CustomerMsas from './CustomerMsas'

const fieldClass = 'h-9 rounded-md border border-[#c7d1e2] bg-white px-3 text-sm'
const buttonClass = 'rounded-md bg-[var(--deshazo-blue)] px-4 py-2 text-sm font-semibold text-white disabled:opacity-50'

export default function DeshazoMsaManager() {
  const [allowed, setAllowed] = useState<boolean | null>(null)
  const [accessError, setAccessError] = useState('')
  const [search, setSearch] = useState('')
  const [submittedSearch, setSubmittedSearch] = useState('')
  const [results, setResults] = useState<DeshazoCustomersResponse | null>(null)
  const [page, setPage] = useState(0)
  const [customer, setCustomer] = useState<DeshazoCustomer | null>(null)
  const [searching, setSearching] = useState(false)
  const [searchError, setSearchError] = useState('')
  const [uploading, setUploading] = useState(false)
  const [uploadError, setUploadError] = useState('')
  const [refresh, setRefresh] = useState(0)
  const [notice, setNotice] = useState('')
  const customerNumber = customer?.customerNo?.trim()

  useEffect(() => {
    let cancelled = false
    canAccessDeshazoMsas()
      .then((value) => { if (!cancelled) setAllowed(value) })
      .catch(() => { if (!cancelled) setAccessError('Could not check access to customer MSAs.') })
    return () => { cancelled = true }
  }, [])

  async function findCustomers(query: string, nextPage: number) {
    setSearching(true)
    setSearchError('')
    setResults(null)
    try {
      setResults(await getDeshazoCustomers({ search: query, page: nextPage, pageSize: 10 }))
      setSubmittedSearch(query)
      setPage(nextPage)
    } catch {
      setSearchError('Could not search customers. Try again.')
    } finally {
      setSearching(false)
    }
  }

  async function upload(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const form = event.currentTarget
    const file = new FormData(form).get('agreement')
    if (!customerNumber || !(file instanceof File) || !file.size) return
    setUploading(true)
    setUploadError('')
    setNotice('')
    try {
      await uploadCustomerMsa(customerNumber, file)
      form.reset()
      setRefresh((value) => value + 1)
      setNotice('Agreement uploaded.')
    } catch (error) {
      setUploadError(error instanceof Error ? error.message : 'Could not upload the agreement.')
    } finally {
      setUploading(false)
    }
  }

  return (
    <div className="space-y-5 px-5 py-5 text-[var(--deshazo-text)] lg:px-7">
      <h1 className="text-[22px] font-semibold">Master Service Agreements</h1>
      {accessError && <p role="alert" className="text-red-700">{accessError}</p>}
      {allowed === null && !accessError && <p role="status">Checking access…</p>}
      {allowed === false && <p>Your account does not have access to customer MSAs.</p>}
      {allowed && (
        <div className="grid gap-5 xl:grid-cols-2">
          <section className="rounded-md border border-[#d3dbea] bg-white p-4">
            <form className="flex flex-wrap items-end gap-2" onSubmit={(event) => {
              event.preventDefault()
              void findCustomers(search.trim(), 0)
            }}>
              <label className="flex min-w-0 flex-1 flex-col gap-2 text-sm font-semibold">
                Find a customer
                <input className={fieldClass} value={search} onChange={(event) => setSearch(event.target.value)}
                  placeholder="Name or customer number" maxLength={50} required />
              </label>
              <button className={buttonClass} disabled={searching || uploading || !search.trim()}>Search</button>
            </form>
            {searching && <p role="status" className="mt-3 text-sm">Searching customers…</p>}
            {searchError && <p role="alert" className="mt-3 text-sm text-red-700">{searchError}</p>}
            {results?.data.length === 0 && <p className="mt-3 text-sm">No customers found.</p>}
            {results && (
              <ul className="mt-3 divide-y divide-[#e2e8f2]">
                {results.data.map((result) => (
                  <li key={result.id}>
                    <button type="button" disabled={uploading || !result.customerNo?.trim()} aria-pressed={customer?.id === result.id}
                      className="flex w-full flex-wrap justify-between gap-2 px-2 py-3 text-left text-sm hover:bg-[#eef4ff] aria-pressed:bg-[#eef4ff] disabled:opacity-50"
                      onClick={() => { setCustomer(result); setUploadError(''); setNotice('') }}>
                      <span className="font-semibold">{result.customerName || 'Customer'}</span>
                      <span>{result.customerNo || 'Missing customer number'}</span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
            {results && results.totalPages > 1 && (
              <div className="mt-3 flex items-center justify-between gap-2 text-sm">
                <button type="button" disabled={page === 0 || uploading} className={buttonClass} onClick={() => void findCustomers(submittedSearch, page - 1)}>Previous</button>
                <span>Page {page + 1} of {results.totalPages}</span>
                <button type="button" disabled={page + 1 === results.totalPages || uploading} className={buttonClass} onClick={() => void findCustomers(submittedSearch, page + 1)}>Next</button>
              </div>
            )}
          </section>
          {customerNumber && (
            <div className="space-y-4" key={customerNumber}>
              <form onSubmit={(event) => void upload(event)} className="space-y-3 rounded-md border border-[#d3dbea] bg-white p-4">
                <h2 className="font-bold">{customer?.customerName || customerNumber}</h2>
                <label className="block text-sm font-semibold">
                  Agreement PDF (up to 10 MB)
                  <input className="mt-2 block w-full text-sm" type="file" name="agreement" accept=".pdf,application/pdf" required disabled={uploading} />
                </label>
                <button className={buttonClass} disabled={uploading}>{uploading ? 'Uploading…' : 'Add agreement'}</button>
                {notice && <p role="status" className="text-sm">{notice}</p>}
                {uploadError && <p role="alert" className="text-sm text-red-700">{uploadError}</p>}
              </form>
              <CustomerMsas key={refresh} customerNumber={customerNumber} />
            </div>
          )}
        </div>
      )}
    </div>
  )
}
