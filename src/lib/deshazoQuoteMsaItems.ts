import type { InspectionMenuItem } from './inspectionMenuItems'
import { supabase } from './supabase'

export type QuoteMenuCustomer = { customer_number: string; customer_name: string }
export type QuoteMsaItem = InspectionMenuItem & { id: string; customerNumber: string }

function requireSupabase() {
  if (!supabase) throw new Error('Supabase is not configured.')
  return supabase
}

export function getQuoteMenuCustomerName(value: string | undefined) {
  const name = value?.replace(/^customer(?: name)?\s*:\s*/i, '').trim() ?? ''
  return /^[-–—]*$/.test(name) ? '' : name
}

export async function findQuoteMenuCustomers(query: string, exact = false) {
  if (!query.trim()) return []
  const { data, error } = await requireSupabase().rpc('find_deshazo_quote_menu_customers', {
    p_query: query.trim(),
    p_exact: exact,
  })
  if (error) throw new Error(error.message)
  return data as QuoteMenuCustomer[]
}

export async function listQuoteMenuCustomers(query: string, offset: number) {
  const { data, error } = await requireSupabase().rpc('list_deshazo_quote_menu_customers', {
    p_query: query.trim(),
    p_offset: offset,
  })
  if (error) throw new Error(error.message)
  return data as QuoteMenuCustomer[]
}

export async function getQuoteMsaItems(customerNumber?: string) {
  const client = requireSupabase()
  const items: QuoteMsaItem[] = []
  const pageSize = 100
  for (let offset = 0; ; offset += pageSize) {
    const query = client.from('deshazo_quote_msa_items')
      .select('id, user_id, customer_number, label, description, internal_cost, customer_price, branches, created_at')
      .order('created_at', { ascending: false }).order('id')
      .range(offset, offset + pageSize - 1)
    const { data, error } = await (customerNumber ? query.eq('customer_number', customerNumber) : query)
    if (error) throw new Error(error.message)
    items.push(...data.map((row) => ({
      id: String(row.id),
      userId: String(row.user_id),
      customerNumber: String(row.customer_number),
      branches: row.branches,
      label: String(row.label),
      description: String(row.description),
      rate: String(row.internal_cost),
      internalCost: String(row.internal_cost),
      customerPrice: String(row.customer_price),
      createdAt: String(row.created_at),
    })))
    if (data.length < pageSize) return items
  }
}

export async function saveQuoteMsaItem(item: InspectionMenuItem, customerNumber: string) {
  const table = requireSupabase().from('deshazo_quote_msa_items')
  const fields = {
    customer_number: customerNumber,
    ...(item.branches && { branches: item.branches }),
    label: item.label,
    description: item.description,
    internal_cost: item.internalCost ?? item.rate,
    customer_price: item.customerPrice ?? item.rate,
  }
  const { error } = item.id
    ? await table.update(fields).eq('id', item.id).select('id').single()
    : await table.insert(fields)
  if (error) throw new Error(error.message)
}

export async function deleteQuoteMsaItem(itemId: string, userId: string) {
  const { data, error } = await requireSupabase().from('deshazo_quote_msa_items')
    .delete().eq('id', itemId).eq('user_id', userId).select('id')
  if (error) throw new Error(error.message)
  return data.length > 0
}
