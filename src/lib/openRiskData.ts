/**
 * Pure data helpers for the Open Risk Items and Asset Fleet pages: the RPC calls
 * backed by the precomputed open_risk_private tables, mapping their JSON into
 * the shapes the pages render, and the error rules for falling back to the
 * legacy loader.
 *
 * No runtime imports: callers pass in the Supabase client, so the module can
 * be unit tested in plain Node (tests/openRiskData.test.mjs).
 */
import type { AssetsPageAnalytics, AssetsServicedAnalytics, AssetUnit } from './portalApi'

export const openRiskPageSize = 24

type RpcError = { message: string; code?: string } | null
type RpcResponse = { data: unknown; error: RpcError }

/** The slice of the supabase-js client these helpers use. */
export type OpenRiskRpcClient = {
  rpc: (fn: string, args: Record<string, unknown>) => PromiseLike<RpcResponse> & {
    abortSignal?: (signal: AbortSignal) => PromiseLike<RpcResponse>
  }
}

export type OpenRiskPageResult = AssetsPageAnalytics & {
  area_options: string[]
  refreshed_at: string | null
}

/**
 * 'unavailable' means the caller should use the legacy loader:
 * 'not-deployed' when the RPC does not exist yet, 'not-refreshed' when its
 * tables have not been populated by the first scheduled refresh.
 */
export type RpcOutcome<T> =
  | { status: 'ok'; value: T }
  | { status: 'unavailable'; reason: 'not-deployed' | 'not-refreshed' }

type RpcUnit = {
  unit_id?: string | null
  unit_name?: string | null
  warehouse_location?: string | null
  interior_location?: string | null
  inspection_date?: string | null
  safety_issue_count?: number | null
  monitor_issue_count?: number | null
}

type RpcOpenRiskPage = {
  units?: RpcUnit[] | null
  total_unit_count?: number | null
  total_safety_issues?: number | null
  total_monitor_issues?: number | null
  area_options?: string[] | null
  refreshed_at?: string | null
}

type RpcFleetLocation = {
  location_value?: string | null
  location_label?: string | null
  total_units?: number | null
  safety_issue_count?: number | null
  monitor_issue_count?: number | null
}

type RpcFleetPayload = {
  locations?: RpcFleetLocation[] | null
  refreshed_at?: string | null
}

const toCount = (value: unknown) => {
  const number = Number(value)
  return Number.isFinite(number) && number > 0 ? Math.trunc(number) : 0
}

const toText = (value: unknown) => (typeof value === 'string' ? value.trim() : '')

/**
 * Formats an inspection date for display. Postgres `date` values arrive as
 * "YYYY-MM-DD"; `new Date()` reads that as UTC midnight, which shows the
 * previous day anywhere west of UTC. Date-only strings are built in local time.
 */
export function formatInspectionDate(value?: string | null, locale?: string) {
  if (!value) return undefined
  const dateOnly = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value)
  const parsed = dateOnly
    ? new Date(Number(dateOnly[1]), Number(dateOnly[2]) - 1, Number(dateOnly[3]))
    : new Date(value)
  if (Number.isNaN(parsed.getTime())) return value
  return parsed.toLocaleDateString(locale, { month: 'short', day: 'numeric', year: 'numeric' })
}

function errorText(error: unknown) {
  if (!error) return ''
  if (error instanceof Error) return error.message
  if (typeof error === 'object') {
    const record = error as { message?: unknown; code?: unknown }
    return `${String(record.code ?? '')} ${String(record.message ?? '')}`
  }
  return String(error)
}

/** The RPC has not been deployed (or PostgREST has not reloaded its schema cache). */
export function isMissingRpcError(error: unknown) {
  return /PGRST202|42883|Could not find the function|schema cache/i.test(errorText(error))
}

/**
 * A view or table is missing or not readable. Timeouts are deliberately not
 * included: treating a slow view as a missing one sent the portal into a
 * fallback that made hundreds of requests.
 */
export function isMissingRelationError(error: unknown) {
  return /does not exist|schema cache|Could not find|PGRST202|PGRST205|42P01|permission denied for (view|table|relation)/i.test(errorText(error))
}

export function isTimeoutError(error: unknown) {
  return /statement timeout|canceling statement|57014/i.test(errorText(error))
}

export function sortAreaOptions(areas: readonly string[]) {
  return [...new Set(areas.map((area) => toText(area)).filter(Boolean))]
    .sort((left, right) => left.localeCompare(right, undefined, { numeric: true, sensitivity: 'base' }))
}

export function mapOpenRiskPage(
  raw: unknown,
  page: number,
  pageSize = openRiskPageSize,
  locale?: string,
): OpenRiskPageResult | null {
  const payload = raw as RpcOpenRiskPage | null
  if (!payload || typeof payload !== 'object' || !payload.refreshed_at) return null

  const unitArray: AssetUnit[] = (payload.units ?? []).map((unit) => ({
    unit_id: toText(unit.unit_id),
    unit_name: toText(unit.unit_name) || toText(unit.unit_id),
    warehouse_location: toText(unit.warehouse_location),
    interior_location: toText(unit.interior_location),
    inspection_date: formatInspectionDate(unit.inspection_date, locale),
    safety_issue_count: toCount(unit.safety_issue_count),
    monitor_issue_count: toCount(unit.monitor_issue_count),
  }))
  const total = toCount(payload.total_unit_count)

  return {
    unit_array: unitArray,
    total_unit_count: total,
    total_safety_issues: toCount(payload.total_safety_issues),
    total_monitor_issues: toCount(payload.total_monitor_issues),
    total_pages: Math.max(1, Math.ceil(total / pageSize)),
    current_page: page,
    area_options: sortAreaOptions(payload.area_options ?? []),
    refreshed_at: payload.refreshed_at,
  }
}

export function mapAssetFleetLocations(raw: unknown): AssetsServicedAnalytics | null {
  const payload = raw as RpcFleetPayload | null
  if (!payload || typeof payload !== 'object' || !payload.refreshed_at) return null

  const servicedAssets = (payload.locations ?? [])
    .map((location) => {
      const totalUnits = toCount(location.total_units)
      const safetyIssueCount = toCount(location.safety_issue_count)
      const monitorIssueCount = toCount(location.monitor_issue_count)
      return {
        location: toText(location.location_label) || toText(location.location_value),
        location_value: toText(location.location_value),
        total_units: totalUnits,
        serviced_units: totalUnits,
        checked_in_display: `${totalUnits} Assets`,
        total_open_issues: safetyIssueCount + monitorIssueCount,
        safety_issue_count: safetyIssueCount,
        monitor_issue_count: monitorIssueCount,
      }
    })
    .filter((location) => location.location_value)
    .sort((left, right) => left.location.localeCompare(right.location))

  const totalAssets = servicedAssets.reduce((sum, location) => sum + location.total_units, 0)
  const safetyIssueCount = servicedAssets.reduce((sum, location) => sum + location.safety_issue_count, 0)
  const monitorIssueCount = servicedAssets.reduce((sum, location) => sum + location.monitor_issue_count, 0)

  return {
    total_serviced_str: `${totalAssets} Assets`,
    total_units_count: totalAssets,
    serviced_units_count: totalAssets,
    total_open_issues: safetyIssueCount + monitorIssueCount,
    safety_issue_count: safetyIssueCount,
    monitor_issue_count: monitorIssueCount,
    serviced_assets: servicedAssets,
  }
}

async function callRpc(client: OpenRiskRpcClient, fn: string, args: Record<string, unknown>, signal?: AbortSignal) {
  const request = client.rpc(fn, args)
  return signal && request.abortSignal ? request.abortSignal(signal) : request
}

export async function fetchOpenRiskPage(
  client: OpenRiskRpcClient,
  params: {
    customer: string
    locations: readonly string[]
    areas: readonly string[]
    page: number
    pageSize?: number
    signal?: AbortSignal
  },
): Promise<RpcOutcome<OpenRiskPageResult>> {
  const pageSize = params.pageSize ?? openRiskPageSize
  const page = Math.max(0, Math.trunc(params.page) || 0)
  const { data, error } = await callRpc(client, 'get_open_risk_assets_page', {
    p_customer: params.customer,
    p_locations: [...params.locations],
    p_areas: [...params.areas],
    p_page: page,
    p_page_size: pageSize,
  }, params.signal)

  if (error) {
    if (isMissingRpcError(error)) return { status: 'unavailable', reason: 'not-deployed' }
    throw new Error(error.message)
  }
  const value = mapOpenRiskPage(data, page, pageSize)
  return value ? { status: 'ok', value } : { status: 'unavailable', reason: 'not-refreshed' }
}

export async function fetchAssetFleetLocations(
  client: OpenRiskRpcClient,
  params: { customer: string; signal?: AbortSignal },
): Promise<RpcOutcome<AssetsServicedAnalytics>> {
  const { data, error } = await callRpc(client, 'get_asset_fleet_locations', { p_customer: params.customer }, params.signal)
  if (error) {
    if (isMissingRpcError(error)) return { status: 'unavailable', reason: 'not-deployed' }
    throw new Error(error.message)
  }
  const value = mapAssetFleetLocations(data)
  return value ? { status: 'ok', value } : { status: 'unavailable', reason: 'not-refreshed' }
}

/**
 * Reads every row of an ordered query one page at a time. `fetchPage` must
 * apply a stable ORDER BY: without one Postgres may return overlapping or
 * missing rows across OFFSET pages.
 */
export async function fetchAllPages<T>(
  fetchPage: (from: number, to: number) => PromiseLike<{ data: unknown[] | null; error: RpcError }>,
  pageSize: number,
  label: string,
) {
  const rows: T[] = []
  for (let from = 0; ; from += pageSize) {
    const { data, error } = await fetchPage(from, from + pageSize - 1)
    if (error) throw new Error(`${label} rows ${from}-${from + pageSize - 1}: ${error.message}`)
    const pageRows = (data ?? []) as T[]
    rows.push(...pageRows)
    if (pageRows.length < pageSize) return rows
  }
}

let measureCounter = 0

/** Records a DevTools Performance entry ("open-risk:<label>") for a load. */
export async function measureLoad<T>(label: string, load: () => Promise<T>): Promise<T> {
  const perf = typeof performance !== 'undefined' && typeof performance.mark === 'function' ? performance : null
  measureCounter += 1
  const start = `open-risk:${label}:start:${measureCounter}`
  perf?.mark(start)
  try {
    return await load()
  } finally {
    try {
      perf?.measure(`open-risk:${label}`, start)
      perf?.clearMarks(start)
    } catch {
      // Measuring is best effort.
    }
  }
}
