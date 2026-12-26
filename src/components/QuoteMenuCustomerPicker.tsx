import { useEffect, useId, useRef, useState } from 'react'
import { listQuoteMenuCustomers, type QuoteMenuCustomer } from '../lib/deshazoQuoteMsaItems'

const pageSize = 50

type Props = {
  label: string
  emptyLabel: string
  customer: QuoteMenuCustomer | null
  currentCustomer?: QuoteMenuCustomer
  input: string
  onChange: (customer: QuoteMenuCustomer | null, input: string) => void
  disabled?: boolean
  allowEmpty?: boolean
}

function customerLabel(customer: QuoteMenuCustomer) {
  return customer.customer_name
    ? `${customer.customer_name} (${customer.customer_number})`
    : customer.customer_number
}

export default function QuoteMenuCustomerPicker({
  label, emptyLabel, customer, currentCustomer, input, onChange, disabled, allowEmpty = true,
}: Props) {
  const inputId = useId()
  const resultsId = useId()
  const inputRef = useRef<HTMLInputElement>(null)
  const [open, setOpen] = useState(false)
  const [page, setPage] = useState(0)
  const [lookup, setLookup] = useState<{
    query: string
    page: number
    customers: QuoteMenuCustomer[]
    error?: boolean
  } | null>(null)

  const query = customer ? '' : input.trim()
  const results = lookup?.query === query && lookup.page === page ? lookup : null
  const pinnedCustomer = query ? undefined : currentCustomer
  const pageCustomers = results?.customers.slice(0, pageSize) ?? []
  const options = pageCustomers.filter((option) => option.customer_number !== pinnedCustomer?.customer_number)
  const hasNextPage = (results?.customers.length ?? 0) > pageSize

  useEffect(() => {
    if (!open || disabled) return
    let active = true
    const timer = window.setTimeout(() => {
      listQuoteMenuCustomers(query, page * pageSize)
        .then((customers) => {
          if (active) setLookup({ query, page, customers })
        })
        .catch(() => {
          if (active) setLookup({ query, page, customers: [], error: true })
        })
    }, query ? 200 : 0)
    return () => {
      active = false
      window.clearTimeout(timer)
    }
  }, [disabled, open, page, query])

  function choose(selected: QuoteMenuCustomer | null) {
    onChange(selected, selected ? customerLabel(selected) : '')
    setPage(0)
    inputRef.current?.focus()
    setOpen(false)
  }

  return (
    <div className="grid gap-1" onBlur={(event) => {
      if (!event.currentTarget.contains(event.relatedTarget)) setOpen(false)
    }}>
      <label htmlFor={inputId} className="text-sm font-semibold">{label}</label>
      <input id={inputId} ref={inputRef} value={input} maxLength={200} autoComplete="off"
        disabled={disabled} aria-controls={open ? resultsId : undefined}
        placeholder={emptyLabel}
        className="w-full rounded-lg border border-[var(--deshazo-border)] bg-white px-3 py-2 text-sm"
        onFocus={() => setOpen(true)} onClick={() => setOpen(true)}
        onChange={(event) => {
          onChange(null, event.currentTarget.value)
          setPage(0)
          setOpen(true)
        }}
        onKeyDown={(event) => {
          if (event.key === 'Escape' && open) {
            event.stopPropagation()
            setOpen(false)
          }
          if (event.key === 'Enter' && open) {
            event.preventDefault()
            if (query && results?.customers.length === 1) choose(results.customers[0])
          }
        }}
      />
      {open && !disabled && (
        <div
          id={resultsId}
          className="overflow-hidden rounded-lg border border-[var(--deshazo-border)] bg-white text-sm"
          onMouseDown={(event) => {
            // Some browsers blur the input before delivering a click to a button.
            if (event.target instanceof Element && event.target.closest('button')) event.preventDefault()
          }}
        >
          <div key={page} className="max-h-56 overflow-y-auto">
            {allowEmpty && (
              <button type="button" className="block w-full px-3 py-2 text-left font-semibold hover:bg-blue-50"
                onClick={() => choose(null)}>{emptyLabel}</button>
            )}
            {pinnedCustomer && (
              <button type="button" className="block w-full px-3 py-2 text-left font-semibold hover:bg-blue-50"
                onClick={() => choose(pinnedCustomer)}>
                {customerLabel(pinnedCustomer)}
                <span className="ml-1 text-xs font-normal text-slate-600">(Current quote)</span>
              </button>
            )}
            {options.map((option) => (
              <button key={option.customer_number} type="button"
                className="block w-full px-3 py-2 text-left hover:bg-blue-50"
                onClick={() => choose(option)}>{customerLabel(option)}</button>
            ))}
            {(!results || results.customers.length === 0) && (
              <p role="status" className="px-3 py-2">
                {results?.error ? 'Could not load customers.' : results ? 'No customers found.' : 'Loading customers…'}
              </p>
            )}
          </div>
          {(page > 0 || hasNextPage) && (
            <div className="flex flex-wrap items-center justify-between gap-2 border-t bg-white px-3 py-2 text-xs">
              <span role="status">
                {pageCustomers.length
                  ? `Customers ${page * pageSize + 1}–${page * pageSize + pageCustomers.length}`
                  : `Page ${page + 1}`}
              </span>
              <div className="flex gap-3">
                <button type="button" className="font-semibold disabled:opacity-40" disabled={page === 0}
                  onClick={() => setPage(page - 1)}>Previous</button>
                <button type="button" className="font-semibold disabled:opacity-40" disabled={!hasNextPage}
                  onClick={() => setPage(page + 1)}>Next</button>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  )
}
