import { ProfileBranchPicker } from './ProfileBranchPicker'
import { useEffect, useState, type FormEvent } from 'react'
import { deleteInspectionMenuItem, saveInspectionMenuItem, getInspectionMenuItems, type InspectionMenuItem } from '../lib/inspectionMenuItems'
import { deleteQuoteMsaItem, findQuoteMenuCustomers, getQuoteMsaItems, saveQuoteMsaItem, type QuoteMenuCustomer, type QuoteMsaItem } from '../lib/deshazoQuoteMsaItems'

const inputClass = 'w-full rounded-lg border border-[var(--deshazo-border)] bg-white px-3 py-2 text-sm'
const buttonClass = 'rounded-lg bg-[var(--deshazo-blue)] px-4 py-2 text-sm font-bold text-white disabled:opacity-50'
const iconButtonClass = 'inline-flex h-8 w-8 items-center justify-center rounded-md border border-[var(--deshazo-border)] disabled:opacity-50'
const money = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' })

function customerOptionLabel(customer: QuoteMenuCustomer) {
  return customer.customer_name
    ? `${customer.customer_name} (${customer.customer_number})`
    : customer.customer_number
}

export default function QuoteMenuSettings({ userId }: { userId: string }) {
  const [kind, setKind] = useState<'new' | 'standard' | 'msa' | null>(null)
  const [editing, setEditing] = useState<InspectionMenuItem | QuoteMsaItem | null>(null)
  const [branches, setBranches] = useState<string[]>([])
  const [customerQuery, setCustomerQuery] = useState('')
  const [customer, setCustomer] = useState<QuoteMenuCustomer | null>(null)
  const [standard, setStandard] = useState<InspectionMenuItem[]>([])
  const [msas, setMsas] = useState<QuoteMsaItem[]>([])
  const [filter, setFilter] = useState('')
  const [loading, setLoading] = useState(true)
  const [customerLookup, setCustomerLookup] = useState<{
    query: string
    customers: QuoteMenuCustomer[]
    error?: string
  } | null>(null)
  const [saving, setSaving] = useState(false)
  const [deletingId, setDeletingId] = useState<string | null>(null)
  const [listError, setListError] = useState('')
  const [formError, setFormError] = useState('')
  const [notice, setNotice] = useState('')
  const [revision, setRevision] = useState(0)

  useEffect(() => {
    let active = true
    Promise.all([getInspectionMenuItems(), getQuoteMsaItems()])
      .then(([menu, agreements]) => {
        if (!active) return
        setStandard(menu?.menuSections.flatMap((section) => section.items) ?? [])
        setMsas(agreements)
      })
      .catch((error: Error) => { if (active) setListError(error.message) })
      .finally(() => { if (active) setLoading(false) })
    return () => { active = false }
  }, [revision])

  const customerSearch = customer ? '' : customerQuery.trim()
  const canChooseCustomer = kind === 'new' || kind === 'msa'

  useEffect(() => {
    if (!canChooseCustomer || !customerSearch) return
    let active = true
    const timer = window.setTimeout(() => {
      findQuoteMenuCustomers(customerSearch)
        .then((customers) => {
          if (active) setCustomerLookup({ query: customerSearch, customers })
        })
        .catch((error: unknown) => {
          if (active) setCustomerLookup({
            query: customerSearch,
            customers: [],
            error: error instanceof Error ? error.message : 'Customer search failed.',
          })
        })
    }, 250)
    return () => {
      active = false
      window.clearTimeout(timer)
    }
  }, [canChooseCustomer, customerSearch])

  function openForm(nextKind: typeof kind, existing: InspectionMenuItem | QuoteMsaItem | null = null) {
    setEditing(existing)
    setBranches(existing?.branches ?? [])
    setKind(nextKind)
    setCustomer(existing && 'customerNumber' in existing ? { customer_number: existing.customerNumber, customer_name: '' } : null)
    setCustomerLookup(null)
    setCustomerQuery(existing && 'customerNumber' in existing ? existing.customerNumber : '')
    setFormError('')
    setNotice('')
  }

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const fields = new FormData(event.currentTarget)
    const value = (name: string) => String(fields.get(name) ?? '').trim()
    const item: InspectionMenuItem = {
      id: editing?.id,
      ...(customer && { branches }),
      label: value('label'),
      description: value('description'),
      rate: value('internalCost'),
      internalCost: value('internalCost'),
      customerPrice: value('customerPrice'),
    }
    if (!item.label || !item.description) {
      setFormError('Enter an item name and description.')
      return
    }
    if (canChooseCustomer && !customer && customerQuery.trim()) {
      setFormError('Choose a customer from the list or clear the Customer field.')
      return
    }
    setSaving(true)
    setFormError('')
    try {
      if (kind === 'msa' && !customer) throw new Error('Select a customer for the MSA item.')
      if (customer) {
        await saveQuoteMsaItem(item, customer.customer_number)
      } else {
        await saveInspectionMenuItem(item)
      }
      openForm(null)
      setNotice(editing ? 'Menu item updated.' : 'Menu item added.')
      setListError('')
      setLoading(true)
      setRevision((current) => current + 1)
    } catch (error) {
      setFormError(error instanceof Error ? error.message : 'The menu item could not be saved.')
    } finally {
      setSaving(false)
    }
  }

  async function deleteItem(item: InspectionMenuItem | QuoteMsaItem) {
    const id = item.id
    if (!id || item.userId !== userId || !window.confirm(`Delete "${item.label}" from the quote menu?`)) return
    setDeletingId(id)
    setListError('')
    setNotice('')
    try {
      const deleted = 'customerNumber' in item
        ? await deleteQuoteMsaItem(id, userId)
        : await deleteInspectionMenuItem(id)
      if (!deleted) throw new Error('This menu item could not be deleted. It may already have been removed.')
      if (editing?.id === id) openForm(null)
      setStandard((items) => items.filter((entry) => entry.id !== id))
      setMsas((items) => items.filter((entry) => entry.id !== id))
      setNotice('Menu item deleted.')
      setRevision((current) => current + 1)
    } catch (error) {
      setListError(error instanceof Error ? error.message : 'The menu item could not be deleted.')
    } finally {
      setDeletingId(null)
    }
  }

  const lookup = customerLookup?.query === customerSearch ? customerLookup : null
  const customerOptions = lookup?.customers ?? []
  const busy = saving || deletingId !== null
  const query = filter.trim().toLowerCase()
  const rows = [...msas, ...standard].filter((item) => (
    [item.label, item.description, 'customerNumber' in item ? item.customerNumber : ''].some((value) => String(value).toLowerCase().includes(query))
  ))

  return (
    <section className="mx-auto max-w-6xl space-y-5">
      <header className="flex flex-wrap items-start justify-between gap-4">
        <h1 className="text-[28px] font-extrabold">Menu items Settings</h1>
        <button className={buttonClass} type="button" disabled={busy} onClick={() => openForm('new')}>Add New Item</button>
      </header>
      {notice && <p role="status">{notice}</p>}
      {kind && (
        <section className="space-y-4 rounded-xl border border-[var(--deshazo-border)] bg-white p-5">
          <h2 className="text-lg font-bold">{kind === 'msa' ? (editing ? 'Edit MSA Item' : 'New MSA Item') : (editing ? 'Edit Menu Item' : 'New Menu Item')}</h2>
          <form key={editing?.id ?? kind} className="grid gap-3 sm:grid-cols-2" onSubmit={(event) => void save(event)}>
            {canChooseCustomer && (
              <>
                <label className="text-sm font-semibold sm:col-span-2">Customer{kind === 'new' ? ' (optional)' : ''}
                  <input className={inputClass} value={customerQuery} maxLength={200}
                    list="quote-menu-customers" autoComplete="off" disabled={busy} required={kind === 'msa'}
                    onChange={(event) => {
                      const nextValue = event.target.value
                      const selected = customerOptions.find((option) => customerOptionLabel(option) === nextValue)
                      if (selected?.customer_number !== customer?.customer_number) setBranches([])
                      setCustomer(selected ?? null)
                      setCustomerQuery(nextValue)
                      setFormError('')
                    }}
                    placeholder="Search by name or customer number" />
                  <datalist id="quote-menu-customers">
                    {customerOptions.map((option) => (
                      <option key={option.customer_number} value={customerOptionLabel(option)} />
                    ))}
                  </datalist>
                </label>
                {customerSearch && !lookup && <p role="status" className="text-sm sm:col-span-2">Searching customers…</p>}
                {lookup?.error && <p role="alert" className="text-sm text-red-700 sm:col-span-2">{lookup.error}</p>}
                {lookup && !lookup.error && customerOptions.length === 0 && (
                  <p role="status" className="text-sm sm:col-span-2">No customers found.</p>
                )}
              </>
            )}
            {customer && (
              <div className="sm:col-span-2">
                <ProfileBranchPicker key={customer.customer_number} customerNumber={customer.customer_number}
                  label="Branches (optional)" value={branches} onChange={setBranches} disabled={busy} />
              </div>
            )}
            <label className="text-sm font-semibold sm:col-span-2">Item name
              <input className={inputClass} name="label" defaultValue={editing?.label} required />
            </label>
            <label className="text-sm font-semibold sm:col-span-2">Description
              <textarea className={inputClass} name="description" defaultValue={editing?.description} required />
            </label>
            <label className="text-sm font-semibold">Internal cost
              <input className={inputClass} type="number" name="internalCost" min="0" max="9999999999.99" step="0.01" defaultValue={editing?.internalCost} required />
            </label>
            <label className="text-sm font-semibold">Customer price
              <input className={inputClass} type="number" name="customerPrice" min="0" max="9999999999.99" step="0.01" defaultValue={editing?.customerPrice} required />
            </label>
            {formError && <p role="alert" className="text-sm text-red-700 sm:col-span-2">{formError}</p>}
            <div className="flex gap-3 sm:col-span-2">
              <button className={buttonClass} disabled={busy || (kind === 'msa' && !customer)}>{saving ? 'Saving…' : 'Save item'}</button>
              <button type="button" className="px-4 text-sm font-semibold" disabled={busy} onClick={() => openForm(null)}>Cancel</button>
            </div>
          </form>
        </section>
      )}
      <section className="space-y-3 overflow-x-auto rounded-xl border border-[var(--deshazo-border)] bg-white p-5">
        <label className="block max-w-md text-sm font-semibold">Filter menu items
          <input className={inputClass} value={filter} onChange={(event) => setFilter(event.target.value)} />
        </label>
        {loading && <p role="status">Loading menu items…</p>}
        {listError && <p role="alert" className="text-red-700">{listError}</p>}
        {!loading && !listError && rows.length === 0 && <p>No menu items found.</p>}
        {rows.length > 0 && (
          <table className="w-full min-w-[640px] text-left text-sm">
            <thead><tr className="border-b"><th className="py-2">Item</th><th>Customer</th><th>Internal cost</th><th>Customer price</th><th><span className="sr-only">Actions</span></th></tr></thead>
            <tbody>
              {rows.map((item) => (
                <tr key={item.id} className="border-b border-[var(--deshazo-border)]">
                  <td className="py-2 pr-4"><strong>{item.label}</strong><p>{item.description}</p></td>
                  <td>{'customerNumber' in item ? String(item.customerNumber) : (
                    <span><span aria-hidden="true">—</span><span className="sr-only">No customer</span></span>
                  )}</td>
                  <td>{money.format(Number(item.internalCost ?? item.rate))}</td>
                  <td>{money.format(Number(item.customerPrice ?? item.rate))}</td>
                  <td>{item.userId === userId && item.id ? (
                    <div className="flex items-center gap-2">
                      <button type="button" disabled={busy} aria-label={`Edit ${item.label}`} title="Edit"
                        className={`${iconButtonClass} text-[var(--deshazo-blue)] hover:bg-blue-50`}
                        onClick={() => openForm('customerNumber' in item ? 'msa' : 'standard', item)}>
                        <svg aria-hidden="true" className="h-4 w-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                          <path d="m15 5 4 4M4 20l4-1 12-12-4-4L4 15l-1 5z" />
                        </svg>
                      </button>
                      <button type="button" disabled={busy} aria-label={`Delete ${item.label}`} title="Delete"
                        aria-busy={deletingId === item.id} className={`${iconButtonClass} text-red-700 hover:bg-red-50`}
                        onClick={() => void deleteItem(item)}>
                        <svg aria-hidden="true" className="h-4 w-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                          <path d="M3 6h18M9 6V3h6v3M5 6l1 15h12l1-15M10 10v7m4-7v7" />
                        </svg>
                      </button>
                    </div>
                  ) : <span className="text-slate-500">View only</span>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>
    </section>
  )
}
