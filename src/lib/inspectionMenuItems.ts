import { supabase } from './supabase'
import { getCurrentUserBranches } from './userTags'

export type InspectionMenuItem = {
  id?: string
  userId?: string
  label: string
  description: string
  rate: string
  internalCost?: string
  customerPrice?: string
  createdAt?: string
  updatedAt?: string
  sourceDocumentId?: string | null
  sourceDocumentName?: string | null
  sourceDocumentBucket?: string | null
  sourceDocumentFilePath?: string | null
  managedInSettings?: boolean
  branches?: string[]
  dNumbers?: string[]
}

export type InspectionMenuItemSection = {
  title: string
  items: InspectionMenuItem[]
}

export type InspectionMenuItemsRecord = {
  userId: string
  menuSections: InspectionMenuItemSection[]
  updatedAt: string
}

type EditableInspectionMenuItemsRow = {
  id: string
  user_id: string
  label: string
  description: string
  rate: string | number
  internal_cost: string | number | null
  customer_price: string | number | null
  source_document_id: string | null
  source_document_name: string | null
  source_document_bucket: string | null
  source_document_file_path: string | null
  managed_in_settings: boolean
  branches: string[] | null
  d_numbers: string[] | null
  display_order: number
  sync_token: string
  created_at: string
  updated_at: string
}

type EditableInspectionMenuItemsInsert = {
  id?: string
  user_id: string
  label: string
  description: string
  rate: string
  internal_cost: string
  customer_price: string
  source_document_id?: string | null
  source_document_name?: string | null
  source_document_bucket?: string | null
  source_document_file_path?: string | null
  branches: string[]
  d_numbers: string[]
  display_order: number
  sync_token: string
}

const inspectionMenuItemsSelect = `
  id,
  user_id,
  label,
  description,
  rate,
  internal_cost,
  customer_price,
  source_document_id,
  source_document_name,
  source_document_bucket,
  source_document_file_path,
  managed_in_settings,
  branches,
  d_numbers,
  display_order,
  sync_token,
  created_at,
  updated_at
`


function createMenuItemId() {
  return globalThis.crypto?.randomUUID?.()
}

function mapMenuItemsRows(userId: string, rows: EditableInspectionMenuItemsRow[]): InspectionMenuItemsRecord | null {
  if (rows.length === 0) return null

  const items: InspectionMenuItem[] = []
  let updatedAt = rows[0]?.updated_at ?? new Date().toISOString()

  rows.forEach((row) => {
    const internalCost = row.internal_cost == null ? String(row.rate) : String(row.internal_cost)
    const customerPrice = row.customer_price == null ? String(row.rate) : String(row.customer_price)

    items.push({
      id: row.id,
      userId: row.user_id,
      label: row.label,
      description: row.description,
      rate: internalCost,
      internalCost,
      customerPrice,
      createdAt: row.created_at,
      updatedAt: row.updated_at,
      sourceDocumentId: row.source_document_id,
      sourceDocumentName: row.source_document_name,
      sourceDocumentBucket: row.source_document_bucket,
      sourceDocumentFilePath: row.source_document_file_path,
      managedInSettings: row.managed_in_settings,
      branches: row.branches ?? [],
      dNumbers: row.d_numbers ?? [],
    })

    if (row.updated_at > updatedAt) updatedAt = row.updated_at
  })

  return {
    userId,
    menuSections: [{ title: 'Menu Items', items: dedupeImportedMenuItems(items) }],
    updatedAt,
  }
}

function normalizeMenuItemText(value: string | null | undefined) {
  return (value ?? '').trim().replace(/\s+/g, ' ').toLowerCase()
}

function normalizeMenuItemMoney(value: string | number | null | undefined) {
  const numericValue = Number(String(value ?? '').replace(/[^0-9.-]/g, ''))
  return Number.isFinite(numericValue) ? numericValue.toFixed(2) : '0.00'
}

function getImportedMenuItemDedupeKey(item: InspectionMenuItem) {
  return [
    normalizeMenuItemText(item.label),
    normalizeMenuItemText(item.description),
    normalizeMenuItemMoney(item.internalCost ?? item.rate),
    normalizeMenuItemMoney(item.customerPrice ?? item.rate),
    normalizeDNumbers(item.dNumbers ?? []).join(','),
  ].join('|')
}

export function dedupeImportedMenuItems(items: InspectionMenuItem[]) {
  const seenImportedKeys = new Set<string>()

  return items.filter((item) => {
    const importedKey = getImportedMenuItemDedupeKey(item)
    if (!importedKey) return true
    if (seenImportedKeys.has(importedKey)) return false

    seenImportedKeys.add(importedKey)
    return true
  })
}

function flattenMenuSections(
  userId: string,
  syncToken: string,
  branches: string[],
  menuSections: InspectionMenuItemSection[],
  dNumbers: string[] = [],
) {
  return menuSections.flatMap((section) =>
    section.items.map((item) => {
      if (item.userId && item.userId !== userId) return null

      const internalCost = item.internalCost ?? item.rate
      const customerPrice = item.customerPrice ?? item.rate
      const itemDNumbers = normalizeDNumbers(item.dNumbers && item.dNumbers.length > 0 ? item.dNumbers : dNumbers)

      const row: EditableInspectionMenuItemsInsert = {
        user_id: userId,
        label: item.label,
        description: item.description,
        rate: internalCost,
        internal_cost: internalCost,
        customer_price: customerPrice,
        source_document_id: item.sourceDocumentId ?? null,
        source_document_name: item.sourceDocumentName ?? null,
        source_document_bucket: item.sourceDocumentBucket ?? null,
        source_document_file_path: item.sourceDocumentFilePath ?? null,
        branches,
        d_numbers: itemDNumbers,
        display_order: 0,
        sync_token: syncToken,
      }

      if (item.id) row.id = item.id
      else {
        const id = createMenuItemId()
        if (id) row.id = id
      }

      return row
    }).filter((row): row is EditableInspectionMenuItemsInsert => Boolean(row)),
  ).map((row, displayOrder) => ({ ...row, display_order: displayOrder }))
}

export function normalizeDNumbers(values: Array<string | null | undefined>) {
  const seen = new Set<string>()

  return values
    .map((value) => normalizeDNumber(value ?? ''))
    .filter((value) => {
      if (!value || seen.has(value)) return false
      seen.add(value)
      return true
    })
}

export function normalizeDNumber(value: string) {
  const normalized = value.trim().replace(/[\s-]+/g, '').toUpperCase()
  if (!normalized) return ''
  return normalized.startsWith('D') ? normalized : `D${normalized}`
}

async function getCurrentUserId() {
  if (!supabase) {
    throw new Error('Supabase is not configured.')
  }

  const { data, error } = await supabase.auth.getUser()
  if (error) throw new Error(error.message)
  if (!data.user) throw new Error('Sign in to save menu items.')
  return data.user.id
}

export async function getInspectionMenuItems(dNumber?: string) {
  if (!supabase) {
    throw new Error('Supabase is not configured.')
  }

  const userId = await getCurrentUserId()
  const normalizedDNumbers = normalizeDNumbers([dNumber])
  let query = supabase
    .from('editable_inspection_menu_items')
    .select(inspectionMenuItemsSelect)
    .order('updated_at', { ascending: false })
    .order('display_order', { ascending: true })
    .order('label', { ascending: true })

  if (normalizedDNumbers.length > 0) {
    query = query.contains('d_numbers', normalizedDNumbers)
  }

  const { data, error } = await query

  if (error) {
    throw new Error(error.message)
  }

  return mapMenuItemsRows(userId, (data ?? []) as EditableInspectionMenuItemsRow[])
}

function mergeMenuItemRows(rows: EditableInspectionMenuItemsRow[]) {
  const rowsById = new Map<string, EditableInspectionMenuItemsRow>()

  rows.forEach((row) => {
    if (!rowsById.has(row.id)) rowsById.set(row.id, row)
  })

  return Array.from(rowsById.values()).sort((firstRow, secondRow) => {
    const updatedComparison = secondRow.updated_at.localeCompare(firstRow.updated_at)
    if (updatedComparison !== 0) return updatedComparison

    if (firstRow.display_order !== secondRow.display_order) return firstRow.display_order - secondRow.display_order
    return firstRow.label.localeCompare(secondRow.label)
  })
}

function parseRateSearchValue(searchValue: string) {
  const normalizedValue = searchValue.replace(/[$,\s]/g, '')
  if (!normalizedValue || !/^-?\d+(\.\d+)?$/.test(normalizedValue)) return null

  return Number(normalizedValue)
}

function applyMenuItemBranchFilter<Query extends { overlaps: (column: string, values: string[]) => Query }>(
  query: Query,
  branches?: string[],
) {
  const normalizedBranches = Array.from(new Set((branches ?? []).map((branch) => branch.trim()).filter(Boolean)))
  return normalizedBranches.length > 0 ? query.overlaps('branches', normalizedBranches) : query
}

export async function searchInspectionMenuItems(searchValue: string, branches?: string[]) {
  if (!supabase) {
    throw new Error('Supabase is not configured.')
  }

  const userId = await getCurrentUserId()
  const normalizedSearchValue = searchValue.trim()
  if (!normalizedSearchValue && !branches?.length) return null

  const likeSearchValue = `%${normalizedSearchValue}%`
  const rateSearchValue = parseRateSearchValue(normalizedSearchValue)
  const searchLimit = 100

  const labelSearch = applyMenuItemBranchFilter(
    supabase
      .from('editable_inspection_menu_items')
      .select(inspectionMenuItemsSelect)
      .ilike('label', likeSearchValue),
    branches,
  )
    .order('updated_at', { ascending: false })
    .order('display_order', { ascending: true })
    .order('label', { ascending: true })
    .limit(searchLimit)

  const descriptionSearch = applyMenuItemBranchFilter(
    supabase
      .from('editable_inspection_menu_items')
      .select(inspectionMenuItemsSelect)
      .ilike('description', likeSearchValue),
    branches,
  )
    .order('updated_at', { ascending: false })
    .order('display_order', { ascending: true })
    .order('label', { ascending: true })
    .limit(searchLimit)

  const rateSearch = rateSearchValue == null
    ? Promise.resolve({ data: [], error: null })
    : applyMenuItemBranchFilter(
        supabase
          .from('editable_inspection_menu_items')
          .select(inspectionMenuItemsSelect)
          .eq('rate', rateSearchValue),
        branches,
      )
        .order('updated_at', { ascending: false })
        .order('display_order', { ascending: true })
        .order('label', { ascending: true })
        .limit(searchLimit)

  const internalCostSearch = rateSearchValue == null
    ? Promise.resolve({ data: [], error: null })
    : applyMenuItemBranchFilter(
        supabase
          .from('editable_inspection_menu_items')
          .select(inspectionMenuItemsSelect)
          .eq('internal_cost', rateSearchValue),
        branches,
      )
        .order('updated_at', { ascending: false })
        .order('display_order', { ascending: true })
        .order('label', { ascending: true })
        .limit(searchLimit)

  const customerPriceSearch = rateSearchValue == null
    ? Promise.resolve({ data: [], error: null })
    : applyMenuItemBranchFilter(
        supabase
          .from('editable_inspection_menu_items')
          .select(inspectionMenuItemsSelect)
          .eq('customer_price', rateSearchValue),
        branches,
      )
        .order('updated_at', { ascending: false })
        .order('display_order', { ascending: true })
        .order('label', { ascending: true })
        .limit(searchLimit)

  const results = await Promise.all(normalizedSearchValue
    ? [labelSearch, descriptionSearch, rateSearch, internalCostSearch, customerPriceSearch]
    : [labelSearch])
  const error = results.find((result) => result.error)?.error
  if (error) {
    throw new Error(error.message)
  }

  const rows = mergeMenuItemRows(
    results.flatMap((result) => (result.data ?? []) as EditableInspectionMenuItemsRow[]),
  ).slice(0, searchLimit)

  return mapMenuItemsRows(userId, rows) ?? {
    userId,
    menuSections: [],
    updatedAt: new Date().toISOString(),
  }
}

export async function upsertInspectionMenuItems(menuSections: InspectionMenuItemSection[], dNumber?: string) {
  if (!supabase) {
    throw new Error('Supabase is not configured.')
  }

  const userId = await getCurrentUserId()
  const branches = await getCurrentUserBranches(userId)
  const normalizedDNumbers = normalizeDNumbers([dNumber])
  const syncToken = createMenuItemId()
  if (!syncToken) {
    throw new Error('Menu items could not be saved because this browser could not create a sync id.')
  }
  const rows = flattenMenuSections(userId, syncToken, branches, menuSections, normalizedDNumbers)

  if (rows.length === 0) {
    let deleteQuery = supabase
      .from('editable_inspection_menu_items')
      .delete()
      .eq('user_id', userId)
      .eq('managed_in_settings', false)

    if (normalizedDNumbers.length > 0) {
      deleteQuery = deleteQuery.contains('d_numbers', normalizedDNumbers)
    }

    const { error: deleteAllError } = await deleteQuery

    if (deleteAllError) {
      throw new Error(deleteAllError.message)
    }

    return {
      userId,
      menuSections: [],
      updatedAt: new Date().toISOString(),
    }
  }

  const { data, error } = await supabase
    .from('editable_inspection_menu_items')
    .upsert(rows, { onConflict: 'id' })
    .select(inspectionMenuItemsSelect)
    .order('updated_at', { ascending: false })
    .order('display_order', { ascending: true })
    .order('label', { ascending: true })

  if (error) {
    throw new Error(error.message)
  }

  let deleteStaleQuery = supabase
    .from('editable_inspection_menu_items')
    .delete()
    .eq('user_id', userId)
    .neq('sync_token', syncToken)
    .eq('managed_in_settings', false)

  if (normalizedDNumbers.length > 0) {
    deleteStaleQuery = deleteStaleQuery.contains('d_numbers', normalizedDNumbers)
  }

  const { error: deleteStaleError } = await deleteStaleQuery

  if (deleteStaleError) {
    throw new Error(deleteStaleError.message)
  }

  return mapMenuItemsRows(userId, (data ?? []) as EditableInspectionMenuItemsRow[]) ?? {
    userId,
    menuSections: [],
    updatedAt: new Date().toISOString(),
  }
}

export async function deleteInspectionMenuItem(menuItemId: string) {
  if (!supabase) {
    throw new Error('Supabase is not configured.')
  }

  const userId = await getCurrentUserId()
  const { data, error } = await supabase
    .from('editable_inspection_menu_items')
    .delete()
    .eq('id', menuItemId)
    .eq('user_id', userId)
    .select('id')

  if (error) {
    throw new Error(error.message)
  }

  return (data ?? []).length > 0
}

export async function saveInspectionMenuItem(item: InspectionMenuItem) {
  if (!supabase) throw new Error('Supabase is not configured.')
  const userId = await getCurrentUserId()
  const id = createMenuItemId()
  if (!id) throw new Error('Could not create the menu item ID.')
  const [row] = flattenMenuSections(userId, id, item.branches ?? [], [{ title: 'Menu Items', items: [item] }])
  const table = supabase.from('editable_inspection_menu_items')
  const { error } = item.id
    ? await table.update({
        label: row.label,
        description: row.description,
        rate: row.rate,
        internal_cost: row.internal_cost,
        customer_price: row.customer_price,
        ...(item.branches && { branches: row.branches }),
      }).eq('id', item.id).eq('user_id', userId).select('id').single()
    : await table.insert({ ...row, managed_in_settings: true })
  if (error) throw new Error(error.message)
}
