// The precomputed Open Risk summary (supabase/migrations/*_open_risk_asset_summary_cache.sql)
// re-implements rules that also live in TypeScript and in the original views. These
// tests fail when one copy changes without the other.
import assert from 'node:assert/strict'
import { readFile, readdir } from 'node:fs/promises'
import test from 'node:test'

const read = (path) => readFile(new URL(path, import.meta.url), 'utf8')

const migrationName = (await readdir(new URL('../supabase/migrations/', import.meta.url)))
  .find((name) => name.endsWith('_open_risk_asset_summary_cache.sql'))
assert.ok(migrationName, 'open risk summary migration exists')

const migration = await read(`../supabase/migrations/${migrationName}`)
const overridesSource = await read('../src/lib/wabashReportingOverrides.ts')
const portalLocationsSource = await read('../src/lib/portalLocations.ts')
const legacyViews = await read('../supabase/deshazo_open_risk_views.sql')

function sqlFunctionBody(name) {
  const start = migration.indexOf(`function open_risk_private.${name}(`)
  assert.ok(start >= 0, `${name} is defined`)
  const bodyStart = migration.indexOf('$fn$', start)
  const bodyEnd = migration.indexOf('$fn$', bodyStart + 4)
  return migration.slice(bodyStart + 4, bodyEnd)
}

const quoted = (text) => Array.from(text.matchAll(/'([^']*)'/g), (match) => match[1])

test('the SQL Wabash Phoenix override covers exactly the TypeScript D#s, work orders and job numbers', () => {
  const body = sqlFunctionBody('wabash_reporting_location')
  const sqlDNumbers = quoted(body.match(/upper\(trim\(coalesce\(p_unit_id[^\n]*/)[0]).filter((value) => value.startsWith('D'))
  const sqlWorkOrders = body.match(/p_work_order_id = any \(array\[([^\]]*)\]/)[1].split(',').map((value) => value.trim())
  const sqlJobNos = quoted(body.match(/trim\(coalesce\(p_job_no[^\n]*/)[0]).filter((value) => /^\d+$/.test(value))

  const tsDNumbers = quoted(overridesSource.match(/WABASH_PHOENIX_INSTALLATION_D_NUMBERS = new Set\(\[([^\]]*)\]/)[1])
  const tsWorkOrders = Array.from(overridesSource.matchAll(/const WABASH_PHOENIX_\w+_WORK_ORDER_ID = (\d+)/g), (match) => match[1])
  const tsJobNos = Array.from(overridesSource.matchAll(/const WABASH_PHOENIX_\w+_JOB_NO = '(\d+)'/g), (match) => match[1])

  assert.deepEqual([...sqlDNumbers].sort(), [...tsDNumbers].sort())
  assert.deepEqual([...sqlWorkOrders].sort(), [...tsWorkOrders].sort())
  assert.deepEqual([...sqlJobNos].sort(), [...tsJobNos].sort())
  assert.equal(tsDNumbers.length, 4)
  assert.equal(tsWorkOrders.length, 3)
  assert.equal(tsJobNos.length, 3)
})

test('the SQL override uses the same Phoenix label and location value as TypeScript', () => {
  const label = overridesSource.match(/locationLabel: '([^']+)'/)[1]
  const value = overridesSource.match(/locationValue: '([^']+)'/)[1]
  assert.match(sqlFunctionBody('wabash_reporting_location'), new RegExp(`then '${label}'`))
  assert.ok(migration.includes(`select '${value}', '${label}'`), 'Phoenix option is added for Wabash')
})

test('SQL location keys normalize like normalizeLocationValue()', () => {
  const tsBody = portalLocationsSource.match(/export function normalizeLocationValue[\s\S]*?\n}/)[0]
  assert.ok(tsBody.includes(".toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '')"))

  const sqlBody = sqlFunctionBody('location_key')
  assert.ok(sqlBody.includes("trim(both '_' from regexp_replace(lower(coalesce(value, '')), '[^a-z0-9]+', '_', 'g'))"))
})

test('SQL issue counts use the same conditions as the original summary view', () => {
  const conditionLists = (sql) => Array.from(sql.matchAll(/upper\(trim\(p\.condition\)\)\s*(?:in \(([^)]*)\)|= '([^']*)')/g), (match) =>
    (match[1] ? quoted(match[1]) : [match[2]]).sort().join('|'))

  const summaryView = legacyViews.slice(legacyViews.indexOf('create or replace view public.deshazo_open_risk_asset_summaries'))
  const legacy = new Set(conditionLists(summaryView.slice(0, summaryView.indexOf('create or replace view', 10))))
  const current = new Set(conditionLists(sqlFunctionBody('refresh_customer')))

  assert.deepEqual([...current].sort(), [...legacy].sort())
  assert.ok(current.has('DO NOT OPERATE / SAFETY|REPAIR'), 'safety conditions')
  assert.ok(current.has('MONITOR'), 'monitor condition')
  assert.ok(current.has('DO NOT OPERATE / SAFETY|MONITOR|REPAIR'), 'actionable conditions')
})

test('the public RPCs are callable by signed-in users only', () => {
  for (const signature of [
    'public.get_open_risk_assets_page(text, text[], text[], integer, integer)',
    'public.get_asset_fleet_locations(text)',
  ]) {
    assert.ok(migration.includes(`revoke all on function ${signature} from public, anon;`), `${signature} revoked from anon`)
    assert.ok(migration.includes(`grant execute on function ${signature} to authenticated;`), `${signature} granted to authenticated`)
  }
  assert.ok(migration.includes('revoke all on schema open_risk_private from public, anon;'))
  assert.ok(migration.includes('revoke all on all functions in schema open_risk_private from public, anon, authenticated;'))
})

test('the latest schedule for each refresh job raises the 2-minute platform statement timeout', async () => {
  // Migrations run in file-name order and cron.schedule with an existing name
  // replaces the job, so the last migration that schedules a job wins.
  const names = (await readdir(new URL('../supabase/migrations/', import.meta.url))).filter((name) => name.endsWith('.sql')).sort()
  const latestCommand = new Map()
  for (const name of names) {
    const sql = await read(`../supabase/migrations/${name}`)
    for (const match of sql.matchAll(/cron\.schedule\(\s*'([^']+open-risk[^']*)',\s*'[^']+',\s*\$\$([\s\S]*?)\$\$/g)) {
      latestCommand.set(match[1], match[2])
    }
  }

  assert.deepEqual([...latestCommand.keys()].sort(), ['full-refresh-deshazo-open-risk-summaries', 'refresh-deshazo-open-risk-summaries'])
  for (const [job, command] of latestCommand) {
    assert.match(command, /^set statement_timeout = '\d+min'; select open_risk_private\.refresh_asset_summaries\((true)?\)$/, job)
  }
})
