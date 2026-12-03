import { supabase } from './supabase'
import { getCustomerFilterValue, getStoredCustomer, normalizeCustomer } from './customerRouting'
import { applyWabashReportingLocationLabel, getWabashReportingLocationOverride } from './wabashReportingOverrides'

const portalParseBaseUrl = (import.meta.env.VITE_PORTAL_PARSE_BASE_URL as string | undefined)?.trim() || ''
const deshazoExternalApiBaseUrl =
  (import.meta.env.VITE_DESHAZO_SYNC_API_BASE_URL as string | undefined)?.trim() ||
  (portalParseBaseUrl ? new URL(portalParseBaseUrl).origin : '') ||
  'https://blockstamp-production-2b9f8bfc27a8.herokuapp.com'
const deshazoExternalApiKey = (import.meta.env.VITE_DESHAZO_EXTERNAL_API_KEY as string | undefined)?.trim() || ''

export type DeshazoInspectionPhoto = {
  id?: string
  content?: string
  label?: string
  createdAt?: string
}

export type DeshazoInspectionPoint = {
  id?: number | string
  name?: string
  condition?: string
  order?: number
  notes?: string | null
  value?: string | number | boolean | null
  remarks?: Array<{ content?: string; note?: string; createdAt?: string }>
  photos?: DeshazoInspectionPhoto[]
}

export type DeshazoInspectionSection = {
  id?: number | string
  name?: string
  order?: number
  points?: DeshazoInspectionPoint[]
}

export type DeshazoInspection = {
  id?: number | string
  type?: string
  status?: string
  date?: string
  completedAt?: string
  remarks?: Array<{ content?: string; note?: string; createdAt?: string }>
  photos?: DeshazoInspectionPhoto[]
  sections?: DeshazoInspectionSection[]
}

export type DeshazoHoist = {
  type?: string
  withTrolley?: boolean
  manufacturer?: string
  capacity?: string
  model?: string
  serialNumber?: string
}

export type DeshazoCrane = {
  id?: number | string
  contactCode?: string
  description?: string
  location?: string
  serviceStatus?: string
  structure?: {
    type?: string
    manufacturer?: string
    capacity?: string
    model?: string
    serialNumber?: string
  }
  hoists?: DeshazoHoist[]
}

export type DeshazoCraneReport = {
  workOrderCraneId?: number | string
  crane?: DeshazoCrane
  inspections?: DeshazoInspection[]
  serviceNotes?: Array<{ id?: string; note?: string; author?: string; createdAt?: string }>
  materialBatches?: Array<{ materials?: Array<Record<string, unknown>> }>
  materialsOrdered?: Array<Record<string, unknown>>
  serviceAttachments?: DeshazoInspectionPhoto[]
}

export type DeshazoGeneralWorkItem = {
  date?: string
  tripNumber?: number
  technician?: string
  serviceNotes?: Array<{ id?: string; note?: string; author?: string; createdAt?: string }>
  materialBatches?: Array<{ materials?: Array<Record<string, unknown>> }>
  materialsOrdered?: Array<Record<string, unknown>>
  photos?: DeshazoInspectionPhoto[]
}

export type DeshazoInspectionReportPayload = {
  workOrderId: number | string
  jobNo?: string
  jobNumber?: string
  jobType?: string
  inspectionType?: string
  inspectionDate?: string
  status?: string
  generalWork?: DeshazoGeneralWorkItem[]
  cranes?: DeshazoCraneReport[]
  createdAt?: string
  updatedAt?: string
}

type DeshazoInspectionReportRow = {
  work_order_id: number
  job_no: string | null
  job_type: string | null
  customer?: string | null
  raw_payload: DeshazoInspectionReportPayload
  synced_at: string
}

type DeshazoExternalWorkOrderRow = {
  work_order_id: number
  customer?: string | null
  job_no: string | null
  sales_order_no: string | null
  job_type: string | null
  status_name: string | null
  customer_location_name: string | null
  service_location_name: string | null
  bill_to_name: string | null
  bill_to_city: string | null
  bill_to_state: string | null
  bill_to_zip_code: string | null
  customer_po_no: string | null
  comment: string | null
  start_date: string | null
  end_date: string | null
  completed_at: string | null
  raw_payload: Record<string, unknown> | null
  created_at?: string | null
}

export type DeshazoSavedWorkOrderSummary = {
  workOrderId: number
  jobNo: string
  salesOrderNo: string
  jobType: string
  statusName: string
  customerName: string
  customerLocationName: string
  serviceLocationName: string
  customerAddress: string
  customerLocationAddress: string
  customerPoNo: string
  comment: string
  startDate: string
  endDate: string
  completedAt: string
  rawPayload: Record<string, unknown> | null
}

export type DeshazoSavedInspectionReport = {
  workOrderId: number
  jobNo: string
  jobType: string
  syncedAt: string
  rawPayload: DeshazoInspectionReportPayload
  summary: DeshazoSavedWorkOrderSummary | null
}

export type DeshazoSavedWorkOrderListItem = DeshazoSavedWorkOrderSummary & {
  hasInspectionReport: boolean
  syncedAt: string
  createdAt: string
}

export type DeshazoSavedInspectionReportMatch = {
  report: DeshazoSavedInspectionReport
  craneIndex: number
  inspectionDate: string
}

export type DeshazoWorkOrdersCsvResult = {
  filename: string
  contentType: string
  rowCount: number
  csv: string
}

export type DeshazoWorkOrderFilters = {
  locations?: string[]
  documentTypes?: string[]
}

export type DeshazoExternalSyncResult = {
  saved: boolean
  pagesProcessed: number
  pageSize: number
  totalCount: number | null
  totalPages: number | null
  workOrdersSeen: number
  reportsSeen: number
  failures: Array<Record<string, unknown>>
}

function resolveSelectedCustomer(customer?: string) {
  return getCustomerFilterValue(normalizeCustomer(customer) || getStoredCustomer())
}

function normalizeSavedReport(
  row: DeshazoInspectionReportRow,
  summary: DeshazoExternalWorkOrderRow | undefined,
): DeshazoSavedInspectionReport {
  return {
    workOrderId: row.work_order_id,
    jobNo: row.job_no ?? row.raw_payload.jobNo ?? row.raw_payload.jobNumber ?? '',
    jobType: row.job_type ?? row.raw_payload.jobType ?? row.raw_payload.inspectionType ?? '',
    syncedAt: row.synced_at,
    rawPayload: row.raw_payload,
    summary: summary ? normalizeSavedWorkOrderSummary(summary) : null,
  }
}

function normalizeSavedWorkOrderSummary(row: DeshazoExternalWorkOrderRow): DeshazoSavedWorkOrderSummary {
  const locationOverride = getWabashReportingLocationOverride({
    customer: row.customer,
    workOrderId: row.work_order_id,
    jobNo: row.job_no,
  })
  const customerLocationAddress = locationOverride?.locationLabel || getCustomerLocationAddress(row.raw_payload)

  return {
    workOrderId: row.work_order_id,
    jobNo: row.job_no ?? '',
    salesOrderNo: row.sales_order_no ?? '',
    jobType: row.job_type ?? '',
    statusName: row.status_name ?? '',
    customerName: row.bill_to_name ?? '',
    customerLocationName: applyWabashReportingLocationLabel(
      { customer: row.customer, workOrderId: row.work_order_id, jobNo: row.job_no },
      row.customer_location_name,
    ),
    serviceLocationName: row.service_location_name ?? '',
    customerAddress: [row.bill_to_city, row.bill_to_state, row.bill_to_zip_code].filter(Boolean).join(' '),
    customerLocationAddress,
    customerPoNo: row.customer_po_no ?? '',
    comment: row.comment ?? '',
    startDate: row.start_date ?? '',
    endDate: row.end_date ?? '',
    completedAt: row.completed_at ?? '',
    rawPayload: row.raw_payload ?? null,
  }
}

function getCustomerLocationAddress(rawPayload: Record<string, unknown> | null) {
  if (!rawPayload || typeof rawPayload !== 'object') return ''
  const customerLocation =
    'customerLocation' in rawPayload && rawPayload.customerLocation && typeof rawPayload.customerLocation === 'object'
      ? (rawPayload.customerLocation as Record<string, unknown>)
      : null

  if (!customerLocation) return ''

  return [
    customerLocation.shipToAddress1,
    customerLocation.shipToAddress2,
    customerLocation.shipToAddress3,
    customerLocation.shipToCity,
    customerLocation.shipToState,
    customerLocation.shipToZipCode,
  ]
    .filter((value): value is string => typeof value === 'string' && value.trim().length > 0)
    .join(', ')
    .replace(', ,', ',')
}

export async function getSavedDeshazoInspectionReports(limit = 20, customer?: string) {
  if (!supabase) {
    throw new Error('Supabase is not configured.')
  }

  const selectedCustomer = resolveSelectedCustomer(customer)
  const { data, error } = await supabase
    .from('deshazo_external_inspection_reports')
    .select('work_order_id, customer, job_no, job_type, raw_payload, synced_at')
    .eq('customer', selectedCustomer)
    .order('synced_at', { ascending: false })
    .limit(limit)

  if (error) {
    throw new Error(error.message)
  }

  const reportRows = (data ?? []) as DeshazoInspectionReportRow[]
  const workOrderIds = reportRows.map((row) => row.work_order_id)
  const summariesById = new Map<number, DeshazoExternalWorkOrderRow>()

  if (workOrderIds.length > 0) {
    const { data: summaryData, error: summaryError } = await supabase
      .from('deshazo_external_work_orders')
      .select(
        'work_order_id, customer, job_no, sales_order_no, job_type, status_name, customer_location_name, service_location_name, bill_to_name, bill_to_city, bill_to_state, bill_to_zip_code, customer_po_no, comment, start_date, end_date, completed_at, raw_payload',
      )
      .eq('customer', selectedCustomer)
      .in('work_order_id', workOrderIds)

    if (summaryError) {
      throw new Error(summaryError.message)
    }

    ;((summaryData ?? []) as DeshazoExternalWorkOrderRow[]).forEach((row) => {
      summariesById.set(row.work_order_id, row)
    })
  }

  return reportRows.map((row) => normalizeSavedReport(row, summariesById.get(row.work_order_id)))
}

export async function getSavedDeshazoInspectionReport(workOrderId: number, customer?: string | null) {
  if (!supabase) {
    throw new Error('Supabase is not configured.')
  }

  // The national quoting link requests one globally unique work-order ID.
  // Customer portal links additionally filter both reads by their route customer.
  const selectedCustomer = customer === null ? null : resolveSelectedCustomer(customer)
  let reportQuery = supabase
    .from('deshazo_external_inspection_reports')
    .select('work_order_id, customer, job_no, job_type, raw_payload, synced_at')
    .eq('work_order_id', workOrderId)
  if (selectedCustomer !== null) reportQuery = reportQuery.eq('customer', selectedCustomer)
  const { data, error } = await reportQuery.maybeSingle()

  if (error) {
    throw new Error(error.message)
  }

  if (!data) return null

  let summaryQuery = supabase
    .from('deshazo_external_work_orders')
    .select(
      'work_order_id, customer, job_no, sales_order_no, job_type, status_name, customer_location_name, service_location_name, bill_to_name, bill_to_city, bill_to_state, bill_to_zip_code, customer_po_no, comment, start_date, end_date, completed_at, raw_payload',
    )
    .eq('work_order_id', workOrderId)
  if (selectedCustomer !== null) summaryQuery = summaryQuery.eq('customer', selectedCustomer)
  const { data: summaryData, error: summaryError } = await summaryQuery.maybeSingle()

  if (summaryError) {
    throw new Error(summaryError.message)
  }

  return normalizeSavedReport(data as DeshazoInspectionReportRow, summaryData as DeshazoExternalWorkOrderRow | undefined)
}

function normalizeDNumber(value?: string | number | null) {
  return String(value ?? '').replace(/[^a-z0-9]/gi, '').toUpperCase()
}

function getCraneReportDate(craneReport: DeshazoCraneReport) {
  return (
    craneReport.inspections?.find((inspection) => inspection.date || inspection.completedAt)?.date ||
    craneReport.inspections?.find((inspection) => inspection.completedAt)?.completedAt ||
    ''
  )
}

function dateScore(value: string) {
  const parsed = new Date(value).getTime()
  return Number.isNaN(parsed) ? -Infinity : parsed
}

export async function getSavedDeshazoInspectionReportMatchesForDNumber(dNumber: string, customer?: string) {
  if (!supabase) {
    throw new Error('Supabase is not configured.')
  }

  const selectedCustomer = resolveSelectedCustomer(customer)
  const normalizedDNumber = normalizeDNumber(dNumber)
  if (!normalizedDNumber) return []

  const { data: craneRows, error: craneError } = await supabase
    .from('deshazo_external_report_cranes')
    .select('work_order_id')
    .eq('customer', selectedCustomer)
    .ilike('contact_code', dNumber)
    .limit(500)

  if (craneError) {
    throw new Error(craneError.message)
  }

  const workOrderIds = Array.from(
    new Set(
      ((craneRows ?? []) as Array<{ work_order_id: number | null }>)
        .map((row) => row.work_order_id)
        .filter((workOrderId): workOrderId is number => typeof workOrderId === 'number'),
    ),
  )

  if (workOrderIds.length === 0) return []

  const { data: reportData, error: reportError } = await supabase
    .from('deshazo_external_inspection_reports')
    .select('work_order_id, customer, job_no, job_type, raw_payload, synced_at')
    .eq('customer', selectedCustomer)
    .in('work_order_id', workOrderIds)

  if (reportError) {
    throw new Error(reportError.message)
  }

  const { data: summaryData, error: summaryError } = await supabase
    .from('deshazo_external_work_orders')
    .select(
      'work_order_id, customer, job_no, sales_order_no, job_type, status_name, customer_location_name, service_location_name, bill_to_name, bill_to_city, bill_to_state, bill_to_zip_code, customer_po_no, comment, start_date, end_date, completed_at, raw_payload',
    )
    .eq('customer', selectedCustomer)
    .in('work_order_id', workOrderIds)

  if (summaryError) {
    throw new Error(summaryError.message)
  }

  const summariesById = new Map<number, DeshazoExternalWorkOrderRow>()
  ;((summaryData ?? []) as DeshazoExternalWorkOrderRow[]).forEach((row) => {
    summariesById.set(row.work_order_id, row)
  })

  const matches: DeshazoSavedInspectionReportMatch[] = []

  ;((reportData ?? []) as DeshazoInspectionReportRow[]).forEach((row) => {
    if (!summariesById.has(row.work_order_id)) return
    const report = normalizeSavedReport(row, summariesById.get(row.work_order_id))
    ;(report.rawPayload.cranes ?? []).forEach((craneReport, craneIndex) => {
      const contactCode = normalizeDNumber(craneReport.crane?.contactCode)
      if (contactCode !== normalizedDNumber) return
      matches.push({
        report,
        craneIndex,
        inspectionDate: getCraneReportDate(craneReport) || report.summary?.endDate || report.summary?.completedAt || '',
      })
    })
  })

  return matches.sort((left, right) =>
    dateScore(right.inspectionDate) - dateScore(left.inspectionDate) ||
    right.report.workOrderId - left.report.workOrderId,
  )
}

function buildLocationSearchTerms(city: string) {
  const trimmed = city.trim()
  if (!trimmed) return []

  const withoutTrailingState = trimmed.replace(/\s+[A-Z]{2}$/i, '').trim()
  return Array.from(new Set([
    trimmed,
    withoutTrailingState,
  ].filter((value) => value.length >= 2)))
}

function getKnownReportingOverrideWorkOrderIds(locationValues: string[], customer: string) {
  if (normalizeCustomer(customer) !== 'wabash') return []
  const selectedLocationValues = new Set(locationValues.map((value) => normalizeCustomer(value)))
  return selectedLocationValues.has('phoenixaz') || selectedLocationValues.has('phoenix')
    ? [61077]
    : []
}

function getLocationTermsFromOptionValues(locationValues: string[]) {
  return locationValues.flatMap((value) => buildLocationSearchTerms(value.replace(/_/g, ' ')))
}

function escapeLikeSearchTerm(term: string) {
  return term.replaceAll('\\', '\\\\').replaceAll('"', '\\"').replaceAll('%', '\\%').replaceAll('_', '\\_')
}

function buildIlikeFilter(column: string, term: string) {
  return `${column}.ilike."%${escapeLikeSearchTerm(term)}%"`
}

function buildWorkOrderLocationFilter(locationValues: string[]) {
  const locationTerms = Array.from(new Set(getLocationTermsFromOptionValues(locationValues)))
  if (locationTerms.length === 0) return ''

  const filters = locationTerms
    .flatMap((term) => {
      return [
        buildIlikeFilter('customer_location_name', term),
        buildIlikeFilter('service_location_name', term),
        buildIlikeFilter('bill_to_city', term),
      ]
    })

  return filters.join(',')
}

function buildWorkOrderLocationFilterWithOverrides(locationValues: string[], customer: string) {
  const filters = [
    buildWorkOrderLocationFilter(locationValues),
    ...getKnownReportingOverrideWorkOrderIds(locationValues, customer).map((workOrderId) => `work_order_id.eq.${workOrderId}`),
  ].filter(Boolean)

  return filters.join(',')
}

function getNewestTimestamp(values: Array<string | null | undefined>) {
  return values
    .filter((value): value is string => typeof value === 'string' && value.trim().length > 0)
    .sort((left, right) => {
      const leftTime = new Date(left).getTime()
      const rightTime = new Date(right).getTime()
      return (Number.isFinite(rightTime) ? rightTime : 0) - (Number.isFinite(leftTime) ? leftTime : 0)
    })[0] ?? ''
}

async function getWorkOrderIdsMatchingLocationFilter(locationFilter: string, customer: string) {
  if (!supabase || !locationFilter) return []

  const rows: Array<{ work_order_id: number }> = []
  const batchSize = 1000

  for (let offset = 0; ; offset += batchSize) {
    const { data, error } = await supabase
      .from('deshazo_external_work_orders')
      .select('work_order_id')
      .eq('customer', customer)
      .or(locationFilter)
      .range(offset, offset + batchSize - 1)

    if (error) {
      throw new Error(error.message)
    }

    const pageRows = (data ?? []) as Array<{ work_order_id: number }>
    rows.push(...pageRows)
    if (pageRows.length < batchSize) break
  }

  return Array.from(new Set(rows.map((row) => row.work_order_id)))
}

function escapeCsvValue(value: unknown) {
  if (value === null || value === undefined) return ''
  const text = typeof value === 'object' ? JSON.stringify(value) : String(value)
  return /[",\n\r]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text
}

function buildCsv(rows: Array<Record<string, unknown>>, columns: string[]) {
  return [
    columns.join(','),
    ...rows.map((row) => columns.map((column) => escapeCsvValue(row[column])).join(',')),
  ].join('\n')
}

export async function getSavedDeshazoWorkOrdersCsv(
  locationValues: string[] = [],
  customer?: string,
): Promise<DeshazoWorkOrdersCsvResult> {
  if (!supabase) {
    throw new Error('Supabase is not configured.')
  }

  if (locationValues.length === 0) {
    throw new Error('Select at least one city to download a CSV.')
  }

  const selectedCustomer = resolveSelectedCustomer(customer)
  const columns = [
    'work_order_id',
    'customer',
    'job_no',
    'sales_order_no',
    'job_type',
    'status_id',
    'status_name',
    'order_status',
    'customer_id',
    'customer_location_id',
    'service_location_id',
    'bill_to_name',
    'bill_to_city',
    'bill_to_state',
    'bill_to_zip_code',
    'customer_location_name',
    'service_location_name',
    'customer_po_no',
    'customer_work_order',
    'comment',
    'dispatch_notes',
    'svc_comment_text',
    'start_date',
    'end_date',
    'order_date',
    'svc_request_date',
    'completed_at',
    'source_created_at',
    'source_updated_at',
    'created_at',
    'updated_at',
    'synced_at',
    'raw_payload',
  ]
  const locationFilter = buildWorkOrderLocationFilterWithOverrides(locationValues, selectedCustomer)
  const rows: Array<Record<string, unknown>> = []
  const batchSize = 1000

  for (let offset = 0; ; offset += batchSize) {
    let query = supabase
      .from('deshazo_external_work_orders')
      .select(columns.join(', '))
      .eq('customer', selectedCustomer)
      .order('start_date', { ascending: false, nullsFirst: false })
      .order('end_date', { ascending: false, nullsFirst: false })
      .order('work_order_id', { ascending: false })
      .range(offset, offset + batchSize - 1)

    if (locationFilter) query = query.or(locationFilter)

    const { data, error } = await query
    if (error) throw new Error(error.message)

    const nextRows = ((data ?? []) as unknown) as Array<Record<string, unknown>>
    rows.push(...nextRows)
    if (nextRows.length < batchSize) break
  }

  const cityPart = locationValues.length === 1 ? locationValues[0] : `${locationValues.length}-cities`
  const datePart = new Date().toISOString().slice(0, 10)

  return {
    filename: `deshazo-work-orders-${cityPart}-${datePart}.csv`,
    contentType: 'text/csv;charset=utf-8;',
    rowCount: rows.length,
    csv: buildCsv(rows, columns),
  }
}

export async function getSavedDeshazoRepairReportsByCity(city: string, customer?: string) {
  if (!supabase) {
    throw new Error('Supabase is not configured.')
  }

  const selectedCustomer = resolveSelectedCustomer(customer)
  const searchTerms = buildLocationSearchTerms(city)
  if (searchTerms.length === 0) return []

  const locationFilters = searchTerms.flatMap((term) => {
    return [
      buildIlikeFilter('customer_location_name', term),
      buildIlikeFilter('service_location_name', term),
    ]
  })

  const { data: summaryData, error: summaryError } = await supabase
    .from('deshazo_external_work_orders')
    .select(
      'work_order_id, customer, job_no, sales_order_no, job_type, status_name, customer_location_name, service_location_name, bill_to_name, bill_to_city, bill_to_state, bill_to_zip_code, customer_po_no, comment, start_date, end_date, completed_at, raw_payload',
    )
    .eq('customer', selectedCustomer)
    .ilike('job_type', '%repair%')
    .or(locationFilters.join(','))
    .order('start_date', { ascending: false, nullsFirst: false })
    .order('end_date', { ascending: false, nullsFirst: false })
    .order('work_order_id', { ascending: false })
    .limit(100)

  if (summaryError) {
    throw new Error(summaryError.message)
  }

  const summaries = (summaryData ?? []) as DeshazoExternalWorkOrderRow[]
  const workOrderIds = summaries.map((row) => row.work_order_id)
  if (workOrderIds.length === 0) return []

  const { data: reportData, error: reportError } = await supabase
    .from('deshazo_external_inspection_reports')
    .select('work_order_id, customer, job_no, job_type, raw_payload, synced_at')
    .eq('customer', selectedCustomer)
    .in('work_order_id', workOrderIds)

  if (reportError) {
    throw new Error(reportError.message)
  }

  const summariesById = new Map<number, DeshazoExternalWorkOrderRow>()
  summaries.forEach((row) => summariesById.set(row.work_order_id, row))

  return ((reportData ?? []) as DeshazoInspectionReportRow[])
    .map((row) => normalizeSavedReport(row, summariesById.get(row.work_order_id)))
    .sort((left, right) =>
      dateScore(right.summary?.startDate || right.summary?.endDate || right.syncedAt) -
      dateScore(left.summary?.startDate || left.summary?.endDate || left.syncedAt) ||
      right.workOrderId - left.workOrderId,
    )
}

export async function getSavedDeshazoWorkOrders(
  limit = 100,
  search = '',
  offset = 0,
  customer?: string,
  filters: DeshazoWorkOrderFilters = {},
) {
  if (!supabase) {
    throw new Error('Supabase is not configured.')
  }

  const selectedCustomer = resolveSelectedCustomer(customer)
  const trimmedSearch = search.trim()
  const escapedSearch = escapeLikeSearchTerm(trimmedSearch)
  const selectedLocations = filters.locations ?? []
  const selectedDocumentTypes = filters.documentTypes ?? []
  const locationFilter = buildWorkOrderLocationFilterWithOverrides(selectedLocations, selectedCustomer)
  const locationMatchedWorkOrderIds =
    locationFilter && trimmedSearch
      ? await getWorkOrderIdsMatchingLocationFilter(locationFilter, selectedCustomer)
      : null

  if (locationMatchedWorkOrderIds && locationMatchedWorkOrderIds.length === 0) {
    return { totalCount: 0, workOrders: [] }
  }

  const matchingDNumberWorkOrderIds = trimmedSearch
    ? await getWorkOrderIdsMatchingDNumberSearch(escapedSearch, selectedCustomer)
    : []

  let query = supabase
    .from('deshazo_external_work_orders')
    .select(
      'work_order_id, customer, job_no, sales_order_no, job_type, status_name, customer_location_name, service_location_name, bill_to_name, bill_to_city, bill_to_state, bill_to_zip_code, customer_po_no, comment, start_date, end_date, completed_at, raw_payload, synced_at, created_at',
      { count: 'exact' },
    )
    .eq('customer', selectedCustomer)
    .order('start_date', { ascending: false, nullsFirst: false })
    .order('end_date', { ascending: false, nullsFirst: false })
    .order('work_order_id', { ascending: false })
    .range(offset, offset + limit - 1)

  if (selectedDocumentTypes.length > 0) {
    query = query.in('job_type', selectedDocumentTypes)
  }

  if (locationMatchedWorkOrderIds) {
    query = query.in('work_order_id', locationMatchedWorkOrderIds)
  } else if (locationFilter) {
    query = query.or(locationFilter)
  }

  if (trimmedSearch) {
    const searchFilters = [
      `job_no.ilike."%${escapedSearch}%"`,
    ]
    const matchingWorkOrderIds = Array.from(new Set(matchingDNumberWorkOrderIds))
    if (matchingWorkOrderIds.length > 0) {
      searchFilters.push(`work_order_id.in.(${matchingWorkOrderIds.join(',')})`)
    }

    query = query.or(
      searchFilters.join(','),
    )
  }

  const { data, error, count } = await query
  if (error) {
    throw new Error(error.message)
  }

  const rows = (data ?? []) as Array<DeshazoExternalWorkOrderRow & { synced_at: string | null }>
  const workOrderIds = rows.map((row) => row.work_order_id)
  const reportIds = new Set<number>()

  if (workOrderIds.length > 0) {
    const { data: reportData, error: reportError } = await supabase
      .from('deshazo_external_inspection_reports')
      .select('work_order_id')
      .eq('customer', selectedCustomer)
      .in('work_order_id', workOrderIds)

    if (reportError) {
      throw new Error(reportError.message)
    }

    ;((reportData ?? []) as Array<{ work_order_id: number }>).forEach((row) => reportIds.add(row.work_order_id))
  }

  return {
    totalCount: count ?? rows.length,
    workOrders: rows.map((row) => ({
      ...normalizeSavedWorkOrderSummary(row),
      hasInspectionReport: reportIds.has(row.work_order_id),
      syncedAt: row.synced_at ?? '',
      createdAt: row.created_at ?? '',
    })),
  }
}

export async function getSavedDeshazoWorkOrderTypes(customer?: string) {
  if (!supabase) {
    throw new Error('Supabase is not configured.')
  }

  const selectedCustomer = resolveSelectedCustomer(customer)
  const types = new Set<string>()
  const batchSize = 1000

  for (let offset = 0; ; offset += batchSize) {
    const { data, error } = await supabase
      .from('deshazo_external_work_orders')
      .select('job_type')
      .eq('customer', selectedCustomer)
      .not('job_type', 'is', null)
      .range(offset, offset + batchSize - 1)

    if (error) {
      throw new Error(error.message)
    }

    const rows = (data ?? []) as Array<{ job_type: string | null }>
    rows.forEach((row) => {
      const jobType = row.job_type?.trim()
      if (jobType) types.add(jobType)
    })
    if (rows.length < batchSize) break
  }

  return Array.from(types).sort((left, right) => left.localeCompare(right))
}

async function getWorkOrderIdsMatchingDNumberSearch(escapedSearch: string, customer: string) {
  if (!supabase) return []

  const { data, error } = await supabase
    .from('deshazo_external_report_cranes')
    .select('work_order_id')
    .eq('customer', customer)
    .ilike('contact_code', `%${escapedSearch}%`)
    .limit(500)

  if (error) {
    throw new Error(error.message)
  }

  return Array.from(
    new Set(
      ((data ?? []) as Array<{ work_order_id: number | null }>)
        .map((row) => row.work_order_id)
        .filter((workOrderId): workOrderId is number => typeof workOrderId === 'number'),
    ),
  )
}

export async function getDeshazoExternalWorkOrdersLastSync() {
  if (!supabase) {
    throw new Error('Supabase is not configured.')
  }

  const { data: syncRunData } = await supabase
    .from('deshazo_external_sync_runs')
    .select('finished_at, started_at')
    .like('sync_type', 'external_work_orders%')
    .order('finished_at', { ascending: false, nullsFirst: false })
    .order('started_at', { ascending: false, nullsFirst: false })
    .limit(1)
    .maybeSingle()

  const { data: checkpointData } = await supabase
    .from('deshazo_external_sync_checkpoints')
    .select('last_successful_sync_at')
    .like('sync_name', 'external_work_orders%')
    .order('last_successful_sync_at', { ascending: false, nullsFirst: false })
    .limit(1)
    .maybeSingle()

  const latestRunTime = getNewestTimestamp([
    syncRunData?.finished_at,
    syncRunData?.started_at,
    checkpointData?.last_successful_sync_at,
  ])

  if (latestRunTime) {
    return latestRunTime
  }

  const { data, error } = await supabase
    .from('deshazo_external_work_orders')
    .select('synced_at')
    .order('synced_at', { ascending: false, nullsFirst: false })
    .limit(1)
    .maybeSingle()

  if (error) throw new Error(error.message)

  return typeof data?.synced_at === 'string' ? data.synced_at : ''
}

export async function syncDeshazoExternalWorkOrders(options: {
  pageSize: number
  maxPages?: number
  page?: number
  latestByDate?: boolean
  nextMissingByDate?: boolean
}) {
  if (!deshazoExternalApiKey) {
    throw new Error('External sync API key is not configured. Add VITE_DESHAZO_EXTERNAL_API_KEY to the frontend environment.')
  }

  const url = new URL('/api/external/work-orders/sync', deshazoExternalApiBaseUrl)
  url.searchParams.set('page', String(options.page ?? 1))
  url.searchParams.set('pageSize', String(options.pageSize))
  if (options.maxPages) url.searchParams.set('maxPages', String(options.maxPages))
  if (options.latestByDate) url.searchParams.set('latestByDate', 'true')
  if (options.nextMissingByDate) url.searchParams.set('nextMissingByDate', 'true')

  const response = await fetch(url.toString(), {
    method: 'POST',
    headers: {
      Accept: 'application/json',
      'X-API-Key': deshazoExternalApiKey,
    },
  })

  const responseText = await response.text()
  let body: unknown = responseText
  try {
    body = JSON.parse(responseText)
  } catch {
    // Keep non-JSON backend errors readable.
  }

  if (!response.ok) {
    const message =
      body && typeof body === 'object' && 'error' in body && typeof body.error === 'string'
        ? body.error
        : `External sync failed with status ${response.status}.`
    throw new Error(message)
  }

  return body as DeshazoExternalSyncResult
}

export function getInspectionStats(report: DeshazoInspectionReportPayload) {
  const cranes = report.cranes ?? []
  let inspections = 0
  let sections = 0
  let points = 0
  let satisfactoryPoints = 0
  let flaggedPoints = 0
  let naPoints = 0
  let photos = 0

  const normalizeStatus = (value?: string | null) => (value ?? '').trim().toUpperCase()
  const isNaStatus = (value: string) => value === 'N/A' || value === 'NA' || value === 'NOT APPLICABLE'
  const isRepairStatus = (value: string) =>
    value === 'REPAIR' || /^REPAIRS?\b/.test(value) || /REPAIR (REQUIRED|NEEDED)/.test(value)
  const isMonitorStatus = (value: string) => value === 'MONITOR' || value === 'MONITORING' || /^MONITOR\b/.test(value)
  const isSafetyStatus = (value: string) => value === 'SAFETY' || value.includes('DO NOT OPERATE') || value.includes('UNSAFE')

  cranes.forEach((craneReport) => {
    ;(craneReport.inspections ?? []).forEach((inspection) => {
      inspections += 1
      photos += inspection.photos?.length ?? 0
      ;(inspection.sections ?? []).forEach((section) => {
        sections += 1
        ;(section.points ?? []).forEach((point) => {
          points += 1
          photos += point.photos?.length ?? 0
          const condition = normalizeStatus(point.condition)
          if (condition === 'SATISFACTORY') {
            satisfactoryPoints += 1
          } else if (isNaStatus(condition)) {
            naPoints += 1
          } else if (isRepairStatus(condition) || isMonitorStatus(condition) || isSafetyStatus(condition)) {
            flaggedPoints += 1
          }
        })
      })
    })
  })

  return {
    craneCount: cranes.length,
    inspectionCount: inspections,
    sectionCount: sections,
    pointCount: points,
    satisfactoryPointCount: satisfactoryPoints,
    flaggedPointCount: flaggedPoints,
    naPointCount: naPoints,
    photoCount: photos,
  }
}
