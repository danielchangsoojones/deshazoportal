import { supabase } from './supabase'

export const maxMsaBytes = 10 * 1024 * 1024

export type DeshazoMsa = {
  path: string
  name: string
}

function msaStorage() {
  if (!supabase) throw new Error('Supabase is not configured.')
  return supabase.storage.from('deshazo-customer-msas')
}

function customerFolder(customerNumber: string) {
  const bytes = new TextEncoder().encode(customerNumber.trim())
  return 'customer-' + Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('')
}

export async function canAccessDeshazoMsas() {
  if (!supabase) throw new Error('Supabase is not configured.')
  const { data, error } = await supabase.rpc('can_access_deshazo_msas')
  if (error) throw error
  return data === true
}

export async function getCustomerMsas(customerNumber: string): Promise<DeshazoMsa[]> {
  const folder = customerFolder(customerNumber)
  const storage = msaStorage()
  const agreements: DeshazoMsa[] = []
  const limit = 100

  for (let offset = 0; ; offset += limit) {
    const { data, error } = await storage.list(folder, {
      limit,
      offset,
      sortBy: { column: 'created_at', order: 'desc' },
    })
    if (error) throw error
    agreements.push(...data.filter((entry) => entry.id).map((entry) => ({
      path: `${folder}/${entry.name}`,
      name: entry.name.slice(37),
    })))
    if (data.length < limit) return agreements
  }
}

export async function uploadCustomerMsa(customerNumber: string, file: File) {
  if (file.size > maxMsaBytes) throw new Error('Choose a PDF no larger than 10 MB.')
  if (!/\.pdf$/i.test(file.name) || await file.slice(0, 5).text() !== '%PDF-') {
    throw new Error('Choose a valid PDF agreement.')
  }

  const name = (file.name.slice(0, -4).replace(/[^a-zA-Z0-9 _.-]/g, '_').trim().slice(0, 150) || 'Agreement') + '.pdf'
  const path = `${customerFolder(customerNumber)}/${crypto.randomUUID()}_${name}`
  const { error } = await msaStorage().upload(path, file, { contentType: 'application/pdf' })
  if (error) throw error
}

export async function getMsaDownloadUrl(agreement: DeshazoMsa) {
  const { data, error } = await msaStorage().createSignedUrl(agreement.path, 60, { download: agreement.name })
  if (error) throw error
  return data.signedUrl
}
