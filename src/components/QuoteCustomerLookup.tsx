import { useEffect, useId, useRef, useState, type FormEvent } from 'react'
import { supabase } from '../lib/supabase'

export type QuoteCustomer = {
  customer_number: string
  customer_name: string
  customer_location: string | null
  customer_address: string | null
  contact_name: string | null
  contact_email: string | null
  contact_phone: string | null
}

export type QuoteCustomerSearchMode = 'customer' | 'contact'

const resultLimit = 50

export default function QuoteCustomerLookup({ quoteId, onApply }: {
  quoteId: string
  onApply: (customer: QuoteCustomer, mode: QuoteCustomerSearchMode) => void
}) {
  const dialog = useRef<HTMLDialogElement>(null)
  const titleId = useId()
  const request = useRef<AbortController | null>(null)
  const [mode, setMode] = useState<QuoteCustomerSearchMode>('customer')
  const [customerNumber, setCustomerNumber] = useState<string | null>(null)
  const [query, setQuery] = useState('')
  const [results, setResults] = useState<QuoteCustomer[]>([])
  const [searching, setSearching] = useState(false)
  const [message, setMessage] = useState('')

  useEffect(() => () => request.current?.abort(), [])

  function closeSearch() {
    request.current?.abort()
    request.current = null
    setSearching(false)
    setCustomerNumber(null)
    setQuery('')
    setResults([])
    setMessage('')
  }

  async function search(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!supabase || !query.trim() || request.current) return

    const controller = new AbortController()
    request.current = controller
    setSearching(true)
    setCustomerNumber(null)
    setResults([])
    setMessage('')
    try {
      const { data, error } = await supabase.rpc('search_deshazo_quote_customers', {
        p_quote_id: quoteId,
        p_query: query.trim(),
        p_mode: mode,
      }).abortSignal(controller.signal)
      if (controller.signal.aborted) return
      if (error) throw error
      if (!Array.isArray(data)) throw new Error('Customer search returned an unexpected response.')

      setResults(data)
      if (!data.length) setMessage(mode === 'customer' ? 'No matching customers or locations found.' : 'No matching contacts found.')
    } catch {
      if (!controller.signal.aborted) setMessage(mode === 'customer'
        ? 'Customer search failed. Try again or enter the details on the quote.'
        : 'Contact search failed. Try again or enter the details on the quote.')
    } finally {
      if (request.current === controller) {
        request.current = null
        setSearching(false)
      }
    }
  }

  const visibleResults = results.slice(0, resultLimit)
  const customers = new Map(visibleResults.map((customer) => [customer.customer_number, customer]))
  const options = mode === 'contact' ? visibleResults : customerNumber
    ? visibleResults.filter((customer) => customer.customer_number === customerNumber)
    : [...customers.values()]

  function apply(customer: QuoteCustomer) {
    onApply(customer, mode)
    dialog.current?.close()
  }

  return (
    <div className="report-inline-action mb-2 flex justify-end">
      <div className="flex gap-2">
        {(['customer', 'contact'] as const).map((searchMode) => (
          <button key={searchMode} type="button" onClick={() => {
            closeSearch()
            setMode(searchMode)
            dialog.current?.showModal()
          }} className="rounded border border-[#bdc4d3] bg-white px-3 py-1.5 text-sm font-semibold text-[var(--deshazo-blue)]">
            {searchMode === 'customer' ? 'Search customers' : 'Search contacts'}
          </button>
        ))}
      </div>
      <dialog ref={dialog} onClose={closeSearch} aria-labelledby={titleId}
        className="m-auto max-h-[85dvh] w-[min(40rem,calc(100%-2rem))] overflow-y-auto rounded-lg border border-[#bdc4d3] bg-white p-5 text-[#222] shadow-xl backdrop:bg-black/40">
        <div className="mb-4 flex items-center justify-between gap-4">
          <h2 id={titleId} className="text-lg font-bold">{mode === 'customer' ? 'Find a customer' : 'Find a contact'}</h2>
          <button type="button" onClick={() => dialog.current?.close()} className="text-sm font-semibold text-[var(--deshazo-blue)]">Close</button>
        </div>
        <form className="flex flex-wrap items-end gap-2" onSubmit={search}>
          <label className="flex min-w-48 flex-1 flex-col gap-1 text-sm font-semibold">
            {mode === 'customer' ? 'Customer name, ID, or location' : 'Contact name or email'}
            <input autoFocus type="search" value={query} maxLength={200} readOnly={searching}
              onChange={(event) => {
                setCustomerNumber(null)
                setQuery(event.currentTarget.value)
                setResults([])
                setMessage('')
              }}
              className="rounded border border-[#bdc4d3] px-2 py-1.5 font-normal" />
          </label>
          <button type="submit" disabled={searching || !query.trim()}
            className="rounded bg-[var(--deshazo-blue)] px-3 py-1.5 text-sm font-semibold text-white disabled:opacity-50">
            Search
          </button>
        </form>
        <div role="status" className="mt-3 text-sm">
          {searching ? 'Searching…' : message || (results.length > resultLimit
            ? 'Showing the first 50 matches. Refine your search to narrow the list.'
            : options.length > 0 ? `${options.length} matching options` : '')}
        </div>
        {customerNumber && (
          <div className="mt-2 flex flex-wrap items-center justify-between gap-2 text-sm">
            <h3 className="font-bold">Choose a location for {customers.get(customerNumber)?.customer_name}</h3>
            <button type="button" className="font-semibold text-[var(--deshazo-blue)]" onClick={() => setCustomerNumber(null)}>
              Back to customers
            </button>
          </div>
        )}
        {options.length > 0 && (
          <ul className="mt-2 divide-y divide-[#d8d8d8] rounded border border-[#d8d8d8]">
            {options.map((customer, index) => (
              <li key={index}>
                <button type="button" className="w-full px-3 py-2 text-left text-sm hover:bg-[#eef4ff] focus-visible:bg-[#eef4ff]"
                  onClick={() => {
                    if (mode === 'customer' && !customerNumber
                      && visibleResults.some((row) => row.customer_number === customer.customer_number
                        && (row.customer_location || row.customer_address))) {
                      setCustomerNumber(customer.customer_number)
                    } else {
                      apply(customer)
                    }
                  }}>
                  {mode === 'contact' && <span className="block font-bold">{customer.contact_name || customer.contact_email}</span>}
                  {!customerNumber && <span className={mode === 'customer' ? 'block font-bold' : 'block'}>
                    {customer.customer_name} ({customer.customer_number})
                  </span>}
                  {(mode === 'contact' || customerNumber) && (
                    <span className="block">{customer.customer_location || customer.customer_address || 'Location unavailable'}</span>
                  )}
                  {(mode === 'contact' || customerNumber) && customer.customer_location && customer.customer_address && <span className="block">{customer.customer_address}</span>}
                  {mode === 'contact' && <span className="block text-[#4d5360]">
                    {[customer.contact_name && customer.contact_email, customer.contact_phone].filter(Boolean).join(' · ')}
                  </span>}
                </button>
              </li>
            ))}
          </ul>
        )}
      </dialog>
    </div>
  )
}
