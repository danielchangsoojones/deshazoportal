import { supabase } from './supabase'

export type QuoteUserRole = 'employee' | 'manager'

export type QuotePortalUser = {
  id: string
  name: string | null
  email: string | null
  role: QuoteUserRole
}

export async function getOwnQuoteRole(): Promise<QuoteUserRole | null> {
  if (!supabase) return null
  const { data, error } = await supabase.rpc('get_own_deshazo_quote_role')
  if (error) throw new Error(error.message)
  return data
}

export async function listQuoteUsers(): Promise<QuotePortalUser[]> {
  if (!supabase) throw new Error('The portal database is unavailable.')
  const { data, error } = await supabase.rpc('list_deshazo_quote_users')
  if (error) throw new Error(error.message)
  return data
}

export async function setQuoteUserRole(id: string, role: QuoteUserRole) {
  if (!supabase) throw new Error('The portal database is unavailable.')
  const { error } = await supabase.rpc('set_deshazo_quote_user_role', { target_user_id: id, new_role: role })
  if (error) throw new Error(error.message)
}
