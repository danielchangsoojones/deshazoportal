import { useEffect, useRef, useState, type FormEvent } from 'react'
import { supabase } from '../lib/supabase'

export type BlankQuoteCustomer = {
  customer_number: string
  customer_name: string
  customer_address: string | null
  contact_name: string | null
  contact_email: string | null
  contact_phone: string | null
}

export default function BlankQuoteCustomerLookup({ quoteId, onApply }: {
  quoteId: string
  onApply: (customer: BlankQuoteCustomer) => void
}) {
  const [customerId, setCustomerId] = useState('')
  const [searching, setSearching] = useState(false)
  const [message, setMessage] = useState('')
  const request = useRef<AbortController | null>(null)

  useEffect(() => () => request.current?.abort(), [])

  async function fillCustomerHeader(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!supabase || !customerId.trim() || request.current) return

    const controller = new AbortController()
    request.current = controller
    setSearching(true)
    setMessage('')
    try {
      const { data, error } = await supabase.rpc('lookup_deshazo_blank_quote_customer', {
        p_quote_id: quoteId,
        p_customer_id: customerId.trim(),
      }).abortSignal(controller.signal).maybeSingle<BlankQuoteCustomer>()
      if (controller.signal.aborted) return
      if (error) throw error
      if (!data) {
        setMessage('No customer found for that ID.')
        return
      }

      onApply(data)
      setMessage(data.customer_address && data.contact_name && data.contact_email && data.contact_phone
        ? 'Customer details filled.'
        : 'Available customer details filled. Enter any missing details on the quote.')
    } catch {
      if (!controller.signal.aborted) setMessage('Customer lookup failed. Try again or enter the details on the quote.')
    } finally {
      request.current = null
      if (!controller.signal.aborted) setSearching(false)
    }
  }

  return (
    <form className="mx-auto mb-4 max-w-3xl rounded-md border border-[#d4d4d4] bg-white p-3" onSubmit={fillCustomerHeader}>
      <div className="flex flex-wrap items-end gap-2">
        <label className="flex flex-col gap-1 text-sm font-bold">
          Customer ID
          <input
            className="rounded border border-[#bdc4d3] px-2 py-1 font-normal"
            value={customerId}
            onChange={(event) => setCustomerId(event.currentTarget.value)}
            placeholder="e.g. NAS"
            maxLength={200}
            disabled={searching}
          />
        </label>
        <button type="submit" className="rounded bg-[var(--deshazo-blue)] px-3 py-1 text-sm font-bold text-white disabled:opacity-50" disabled={searching || !customerId.trim()}>
          {searching ? 'Looking up customer…' : 'Fill customer details'}
        </button>
      </div>
      {message && <p role="status" className="mt-2 text-sm">{message}</p>}
    </form>
  )
}
