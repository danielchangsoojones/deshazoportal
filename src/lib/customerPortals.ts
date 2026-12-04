import { buildCustomerPath, getCustomerDisplayName, normalizeCustomer } from './customerRouting'
import { supabase } from './supabase'

export type CustomerPortal = {
  customer: string
  label: string
  href: string
}

export const customerPortalsPageSize = 50

export async function getCustomerPortalsPage({ page, search, signal }: {
  page: number
  search: string
  signal: AbortSignal
}): Promise<{ portals: CustomerPortal[]; hasNextPage: boolean }> {
  if (!supabase) {
    throw new Error('Supabase is not configured. Add VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY.')
  }

  const searchSlug = normalizeCustomer(search)
  if (search.trim() && !searchSlug) return { portals: [], hasNextPage: false }

  const start = page * customerPortalsPageSize
  let query = supabase
    .from('deshazo_customer_portals')
    .select('slug')
    .order('slug', { ascending: true })
    .range(start, start + customerPortalsPageSize)
    .abortSignal(signal)

  if (searchSlug) query = query.like('slug', `%${searchSlug}%`)
  const { data, error } = await query
  if (error) throw new Error(error.message)

  const rows = (data ?? []) as { slug: string }[]
  return {
    portals: rows.slice(0, customerPortalsPageSize).map(({ slug }) => ({
      customer: slug,
      label: getCustomerDisplayName(slug),
      href: buildCustomerPath(slug, '/dashboard'),
    })),
    hasNextPage: rows.length > customerPortalsPageSize,
  }
}
