// A US timezone makes the date-only off-by-one bug observable. Set before any Date use.
process.env.TZ = 'America/Chicago'

import assert from 'node:assert/strict'
import { mkdtemp, readFile, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { pathToFileURL } from 'node:url'
import ts from 'typescript'

async function importTypeScriptModule(sourcePath) {
  const source = await readFile(sourcePath, 'utf8')
  const transpiled = ts.transpileModule(source, {
    compilerOptions: {
      module: ts.ModuleKind.ES2022,
      target: ts.ScriptTarget.ES2022,
    },
  })
  const tempDir = await mkdtemp(join(tmpdir(), 'deshazo-open-risk-data-'))
  const modulePath = join(tempDir, 'openRiskData.mjs')
  await writeFile(modulePath, transpiled.outputText)
  // A file:// URL keeps the dynamic import working on Windows, where absolute paths are not valid specifiers.
  return import(pathToFileURL(modulePath).href)
}

const data = await importTypeScriptModule(new URL('../src/lib/openRiskData.ts', import.meta.url))

const refreshedAt = '2026-12-15T01:32:38.805Z'

/**
 * Minimal stand-in for supabase.rpc(). `respond(call)` receives { fn, args, signal }
 * and returns { data, error }.
 */
function createRpcClient(respond) {
  const calls = []
  return {
    calls,
    rpc(fn, args) {
      const call = { fn, args, signal: undefined }
      calls.push(call)
      const run = () => Promise.resolve(respond(call))
      return {
        then: (resolve, reject) => run().then(resolve, reject),
        abortSignal(signal) {
          call.signal = signal
          return run()
        },
      }
    },
  }
}

test('formats Postgres date-only values on the same calendar day in US timezones', () => {
  // The naive parse shows the previous day west of UTC; this is the bug being fixed.
  const naive = new Date('2026-03-05').toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })
  assert.equal(naive, 'Mar 4, 2026')

  assert.equal(data.formatInspectionDate('2026-03-05', 'en-US'), 'Mar 5, 2026')
  assert.equal(data.formatInspectionDate('2026-01-01', 'en-US'), 'Jan 1, 2026')
})

test('formats full timestamps, and passes through empty or unparseable values', () => {
  assert.equal(data.formatInspectionDate('2026-03-05T18:00:00Z', 'en-US'), 'Mar 5, 2026')
  assert.equal(data.formatInspectionDate(null), undefined)
  assert.equal(data.formatInspectionDate(''), undefined)
  assert.equal(data.formatInspectionDate('not a date'), 'not a date')
})

test('treats only a missing RPC as "not deployed", never a timeout', () => {
  assert.equal(data.isMissingRpcError({ code: 'PGRST202', message: 'Could not find the function public.get_open_risk_assets_page' }), true)
  assert.equal(data.isMissingRpcError({ code: '42883', message: 'function does not exist' }), true)
  assert.equal(data.isMissingRpcError({ code: '57014', message: 'canceling statement due to statement timeout' }), false)
  assert.equal(data.isMissingRpcError(new Error('permission denied for function')), false)
  assert.equal(data.isMissingRpcError(null), false)
})

test('does not classify timeouts or unrelated "function" errors as a missing view', () => {
  assert.equal(data.isMissingRelationError(new Error('relation "public.deshazo_open_risk_asset_summaries" does not exist')), true)
  assert.equal(data.isMissingRelationError({ code: 'PGRST205', message: 'Could not find the table' }), true)
  assert.equal(data.isMissingRelationError(new Error('canceling statement due to statement timeout')), false)
  assert.equal(data.isMissingRelationError(new Error('aggregate function calls cannot be nested')), false)

  assert.equal(data.isTimeoutError(new Error('canceling statement due to statement timeout')), true)
  assert.equal(data.isTimeoutError({ code: '57014', message: '' }), true)
  assert.equal(data.isTimeoutError(new Error('relation does not exist')), false)
})

test('sorts area options naturally and removes blanks and exact duplicates', () => {
  assert.deepEqual(
    data.sortAreaOptions(['Bay 10', 'Bay 2', ' Bay 2 ', '', 'Bay 1', '  ']),
    ['Bay 1', 'Bay 2', 'Bay 10'],
  )
})

test('maps an RPC page into the card shape the page renders', () => {
  const page = data.mapOpenRiskPage({
    units: [
      {
        unit_id: 'D502402',
        unit_name: 'D502402 Bridge crane',
        warehouse_location: 'Evansville, IN',
        interior_location: 'Bay 2',
        inspection_date: '2026-12-03',
        safety_issue_count: 7,
        monitor_issue_count: 0,
      },
      { unit_id: 'D1', unit_name: '', safety_issue_count: -3, monitor_issue_count: 'x' },
    ],
    total_unit_count: 202,
    total_safety_issues: 144,
    total_monitor_issues: 60,
    area_options: ['Bay 10', 'Bay 2'],
    refreshed_at: refreshedAt,
  }, 3, 24, 'en-US')

  assert.equal(page.unit_array.length, 2)
  assert.deepEqual(page.unit_array[0], {
    unit_id: 'D502402',
    unit_name: 'D502402 Bridge crane',
    warehouse_location: 'Evansville, IN',
    interior_location: 'Bay 2',
    inspection_date: 'Dec 3, 2026',
    safety_issue_count: 7,
    monitor_issue_count: 0,
  })
  // A missing name falls back to the D#; bad counts become zero.
  assert.equal(page.unit_array[1].unit_name, 'D1')
  assert.equal(page.unit_array[1].safety_issue_count, 0)
  assert.equal(page.unit_array[1].monitor_issue_count, 0)
  assert.equal(page.unit_array[1].inspection_date, undefined)

  assert.equal(page.total_unit_count, 202)
  assert.equal(page.total_safety_issues, 144)
  assert.equal(page.total_monitor_issues, 60)
  assert.equal(page.total_pages, 9)
  assert.equal(page.current_page, 3)
  assert.deepEqual(page.area_options, ['Bay 2', 'Bay 10'])
  assert.equal(page.refreshed_at, refreshedAt)
})

test('returns null for a page the scheduled refresh has not populated yet', () => {
  assert.equal(data.mapOpenRiskPage({ units: [], refreshed_at: null }, 0), null)
  assert.equal(data.mapOpenRiskPage(null, 0), null)
  assert.equal(data.mapAssetFleetLocations({ locations: [], refreshed_at: null }), null)
})

test('an empty result still reports one page', () => {
  const page = data.mapOpenRiskPage({ units: [], total_unit_count: 0, area_options: [], refreshed_at: refreshedAt }, 0)
  assert.equal(page.total_pages, 1)
  assert.deepEqual(page.unit_array, [])
})

test('maps Asset Fleet locations sorted by label with totals', () => {
  const fleet = data.mapAssetFleetLocations({
    locations: [
      { location_value: 'moreno_valley_ca', location_label: 'Moreno Valley, CA', total_units: 51, safety_issue_count: 10, monitor_issue_count: 4 },
      { location_value: 'cadiz_ky', location_label: 'Cadiz, KY', total_units: 151, safety_issue_count: 30, monitor_issue_count: 12 },
      { location_value: 'harrison_ar', location_label: 'Harrison, AR', total_units: 0, safety_issue_count: 0, monitor_issue_count: 0 },
      { location_value: '', location_label: 'No value', total_units: 3 },
    ],
    refreshed_at: refreshedAt,
  })

  assert.deepEqual(fleet.serviced_assets.map((location) => location.location), ['Cadiz, KY', 'Harrison, AR', 'Moreno Valley, CA'])
  assert.deepEqual(fleet.serviced_assets[0], {
    location: 'Cadiz, KY',
    location_value: 'cadiz_ky',
    total_units: 151,
    serviced_units: 151,
    checked_in_display: '151 Assets',
    total_open_issues: 42,
    safety_issue_count: 30,
    monitor_issue_count: 12,
  })
  assert.equal(fleet.total_serviced_str, '202 Assets')
  assert.equal(fleet.total_units_count, 202)
  assert.equal(fleet.safety_issue_count, 40)
  assert.equal(fleet.monitor_issue_count, 16)
  assert.equal(fleet.total_open_issues, 56)
})

test('fetchOpenRiskPage sends the filters and page to the RPC with the abort signal', async () => {
  const client = createRpcClient(() => ({
    data: { units: [], total_unit_count: 30, area_options: [], refreshed_at: refreshedAt },
    error: null,
  }))
  const controller = new AbortController()
  const locations = ['cadiz_ky']
  const outcome = await data.fetchOpenRiskPage(client, {
    customer: "o'neal steel",
    locations,
    areas: ['Bay 2'],
    page: 1.7,
    signal: controller.signal,
  })

  assert.equal(outcome.status, 'ok')
  assert.equal(outcome.value.total_pages, 2)
  assert.equal(client.calls.length, 1)
  assert.equal(client.calls[0].fn, 'get_open_risk_assets_page')
  assert.deepEqual(client.calls[0].args, {
    p_customer: "o'neal steel",
    p_locations: ['cadiz_ky'],
    p_areas: ['Bay 2'],
    p_page: 1,
    p_page_size: 24,
  })
  assert.notEqual(client.calls[0].args.p_locations, locations, 'passes a copy, not the caller array')
  assert.equal(client.calls[0].signal, controller.signal)
})

test('fetchOpenRiskPage clamps negative pages to the first page', async () => {
  const client = createRpcClient(() => ({ data: { units: [], refreshed_at: refreshedAt }, error: null }))
  await data.fetchOpenRiskPage(client, { customer: 'wabash', locations: [], areas: [], page: -4 })
  assert.equal(client.calls[0].args.p_page, 0)
})

test('fetchOpenRiskPage reports why the legacy loader is needed', async () => {
  const missing = createRpcClient(() => ({ data: null, error: { code: 'PGRST202', message: 'Could not find the function' } }))
  assert.deepEqual(
    await data.fetchOpenRiskPage(missing, { customer: 'wabash', locations: [], areas: [], page: 0 }),
    { status: 'unavailable', reason: 'not-deployed' },
  )

  const empty = createRpcClient(() => ({ data: { units: [], refreshed_at: null }, error: null }))
  assert.deepEqual(
    await data.fetchOpenRiskPage(empty, { customer: 'wabash', locations: [], areas: [], page: 0 }),
    { status: 'unavailable', reason: 'not-refreshed' },
  )
})

test('fetchOpenRiskPage surfaces other errors, including timeouts', async () => {
  const timeout = createRpcClient(() => ({ data: null, error: { code: '57014', message: 'canceling statement due to statement timeout' } }))
  await assert.rejects(
    data.fetchOpenRiskPage(timeout, { customer: 'wabash', locations: [], areas: [], page: 0 }),
    /statement timeout/,
  )
})

test('fetchAssetFleetLocations calls the fleet RPC and maps the result', async () => {
  const client = createRpcClient(() => ({
    data: { locations: [{ location_value: 'cadiz_ky', location_label: 'Cadiz, KY', total_units: 2 }], refreshed_at: refreshedAt },
    error: null,
  }))
  const outcome = await data.fetchAssetFleetLocations(client, { customer: 'wabash' })
  assert.equal(client.calls[0].fn, 'get_asset_fleet_locations')
  assert.deepEqual(client.calls[0].args, { p_customer: 'wabash' })
  assert.equal(outcome.status, 'ok')
  assert.equal(outcome.value.total_units_count, 2)

  const missing = createRpcClient(() => ({ data: null, error: { code: 'PGRST202', message: 'Could not find the function' } }))
  assert.deepEqual(await data.fetchAssetFleetLocations(missing, { customer: 'wabash' }), { status: 'unavailable', reason: 'not-deployed' })

  const broken = createRpcClient(() => ({ data: null, error: { message: 'permission denied for function get_asset_fleet_locations' } }))
  await assert.rejects(data.fetchAssetFleetLocations(broken, { customer: 'wabash' }), /permission denied/)
})

test('fetchAllPages requests consecutive ranges until a short page', async () => {
  const ranges = []
  const rows = Array.from({ length: 2500 }, (_, index) => ({ id: index }))
  const result = await data.fetchAllPages(async (from, to) => {
    ranges.push([from, to])
    return { data: rows.slice(from, to + 1), error: null }
  }, 1000, 'summary')

  assert.deepEqual(ranges, [[0, 999], [1000, 1999], [2000, 2999]])
  assert.equal(result.length, 2500)
  assert.equal(result[2499].id, 2499)
})

test('fetchAllPages makes one extra request when the total is an exact multiple of the page size', async () => {
  const ranges = []
  const rows = Array.from({ length: 2000 }, (_, index) => index)
  const result = await data.fetchAllPages(async (from, to) => {
    ranges.push([from, to])
    return { data: rows.slice(from, to + 1), error: null }
  }, 1000, 'summary')
  assert.equal(ranges.length, 3)
  assert.equal(result.length, 2000)
})

test('fetchAllPages names the table and range in errors', async () => {
  await assert.rejects(
    data.fetchAllPages(async () => ({ data: null, error: { message: 'boom' } }), 1000, 'deshazo_open_risk_asset_summaries'),
    /deshazo_open_risk_asset_summaries rows 0-999: boom/,
  )
})

test('measureLoad returns the result, records a performance entry, and rethrows failures', async () => {
  performance.clearMeasures('open-risk:unit-test')
  assert.equal(await data.measureLoad('unit-test', async () => 42), 42)
  assert.equal(performance.getEntriesByName('open-risk:unit-test').length, 1)

  await assert.rejects(data.measureLoad('unit-test', async () => { throw new Error('load failed') }), /load failed/)
  assert.equal(performance.getEntriesByName('open-risk:unit-test').length, 2)
})
