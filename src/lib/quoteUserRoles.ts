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

export async function getQuoteUserBranches(userId: string): Promise<string[]> {
  if (!supabase) throw new Error('The portal database is unavailable.')
  const { data, error } = await supabase.rpc('get_deshazo_quote_branches', { target: userId })
  if (error) throw new Error(error.message)
  return data ?? []
}

export async function setQuoteUserBranches(userId: string, branches: string[]): Promise<string[]> {
  if (!supabase) throw new Error('The portal database is unavailable.')
  const { data, error } = await supabase.rpc('set_deshazo_quote_branches', { target: userId, codes: branches })
  if (error) throw new Error(error.message)
  return data
}

export async function canSelfAssignQuoteBranches(): Promise<boolean> {
  if (!supabase) return false
  const { data, error } = await supabase.rpc('can_self_assign_deshazo_quote_branches')
  if (error) throw new Error(error.message)
  return data === true
}

export async function addOwnInitialQuoteBranches(branches: string[]): Promise<string[]> {
  if (!supabase) throw new Error('The portal database is unavailable.')
  const { data, error } = await supabase.rpc('add_own_initial_deshazo_quote_branches', { codes: branches })
  if (error) throw new Error(error.message)
  return data
}

export type BranchNotes = { frequent: string | null; periodic: string | null }

export async function getQuoteBranchNotes(branch: string): Promise<BranchNotes | null> {
  if (!supabase) throw new Error('The portal database is unavailable.')
  const { data, error } = await supabase.rpc('get_deshazo_quote_branch_notes', { code: branch })
  if (error) throw new Error(error.message)
  return data
}

export async function setQuoteBranchNotes(branches: string[], notes: BranchNotes) {
  if (!supabase) throw new Error('The portal database is unavailable.')
  const { error } = await supabase.rpc('set_deshazo_quote_branch_notes', {
    codes: branches, frequent_note: notes.frequent, periodic_note: notes.periodic,
  })
  if (error) throw new Error(error.message)
}

export async function getQuoteBranchLaborSellRate(branch: string): Promise<number | null> {
  if (!supabase) throw new Error('The portal database is unavailable.')
  const { data, error } = await supabase.rpc('get_deshazo_branch_labor_sell_rate', { code: branch })
  if (error) throw new Error(error.message)
  return data
}

export async function setQuoteBranchLaborSellRate(branch: string, rate: number | null) {
  if (!supabase) throw new Error('The portal database is unavailable.')
  const { error } = await supabase.rpc('set_deshazo_branch_labor_sell_rate', { code: branch, rate })
  if (error) throw new Error(error.message)
}
