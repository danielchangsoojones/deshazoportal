import { useEffect, useState } from 'react'
import { findQuoteMenuCustomers, getQuoteMsaItems, type QuoteMenuCustomer, type QuoteMsaItem } from './deshazoQuoteMsaItems'

export function useQuoteMsaMenu(customerName: string, selectedCustomerNumber: string) {
  const [customerLookup, setCustomerLookup] = useState<{ name: string; customers: QuoteMenuCustomer[]; error?: string } | null>(null)
  const [itemLookup, setItemLookup] = useState<{ number: string; items: QuoteMsaItem[]; error?: string } | null>(null)

  useEffect(() => {
    if (!customerName) return
    let active = true
    const timer = window.setTimeout(() => {
      findQuoteMenuCustomers(customerName, true)
        .then((customers) => { if (active) setCustomerLookup({ name: customerName, customers }) })
        .catch(() => { if (active) setCustomerLookup({ name: customerName, customers: [], error: 'Could not match the quote customer for MSA pricing.' }) })
    }, 250)
    return () => {
      active = false
      window.clearTimeout(timer)
    }
  }, [customerName])

  const currentLookup = customerLookup?.name === customerName ? customerLookup : null
  const customers = currentLookup?.customers ?? []
  const customer = customers.length === 1
    ? customers[0]
    : customers.find((option) => option.customer_number === selectedCustomerNumber)
  const customerNumber = customer?.customer_number ?? ''

  useEffect(() => {
    if (!customerNumber) return
    let active = true
    let request = 0
    const load = () => {
      const currentRequest = ++request
      getQuoteMsaItems(customerNumber)
        .then((items) => {
          if (active && currentRequest === request) setItemLookup({ number: customerNumber, items })
        })
        .catch(() => {
          if (active && currentRequest === request) {
            setItemLookup({ number: customerNumber, items: [], error: 'Could not load MSA pricing for this customer.' })
          }
        })
    }
    load()
    window.addEventListener('focus', load)
    return () => {
      active = false
      window.removeEventListener('focus', load)
    }
  }, [customerNumber])

  const currentItems = itemLookup?.number === customerNumber ? itemLookup : null
  return {
    customers,
    customerNumber,
    items: currentItems?.items ?? [],
    error: currentLookup?.error || currentItems?.error,
  }
}
