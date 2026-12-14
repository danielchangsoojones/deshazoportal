import { useEffect, useId, useRef, useState, type FormEvent } from 'react'
import { getQuoteBranchLaborSellRate, setQuoteBranchLaborSellRate } from '../lib/quoteUserRoles'
import { ProfileBranchPicker } from './ProfileBranchPicker'

const button = 'rounded-lg border border-[var(--deshazo-border)] bg-white px-3 py-2 text-sm font-bold text-[var(--deshazo-blue)] hover:bg-[var(--deshazo-surface)] disabled:opacity-50'

export default function QuoteLaborSellRate({ onClose }: { onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null)
  const titleId = useId()
  const [branches, setBranches] = useState<string[]>([])
  const [rate, setRate] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const [message, setMessage] = useState('')
  const branch = branches[0]

  useEffect(() => {
    const element = dialog.current
    if (element && !element.open) element.showModal()
  }, [])

  useEffect(() => {
    if (!branch) return
    let active = true
    getQuoteBranchLaborSellRate(branch).then((saved) => {
      if (active) setRate(saved === null ? '' : String(saved))
    }).catch((failure: Error) => {
      if (active) setError(failure.message)
    })
    return () => { active = false }
  }, [branch])

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!branch || rate === null || saving) return

    const value = rate.trim()
    const hourlyRate = value ? Number(value) : null
    setError('')
    setMessage('')
    if (hourlyRate !== null && (!/^\d+(?:\.\d{1,2})?$/.test(value) || !Number.isSafeInteger(Math.round(hourlyRate * 100)))) {
      setError('Enter a nonnegative hourly rate with up to two decimal places.')
      return
    }
    setSaving(true)
    try {
      await setQuoteBranchLaborSellRate(branch, hourlyRate)
      setMessage(`Default labor sell rate saved for Branch ${branch}.`)
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : 'Unable to save the labor sell rate.')
    } finally {
      setSaving(false)
    }
  }

  return (
    <dialog ref={dialog} aria-labelledby={titleId} onClose={onClose}
      className="fixed inset-0 m-auto max-h-[85vh] w-[min(32rem,calc(100%-2rem))] overflow-y-auto rounded-2xl border border-[var(--deshazo-border)] bg-white p-0 text-[var(--deshazo-text)] shadow-xl backdrop:bg-slate-900/50">
      <header className="flex items-center justify-between gap-4 border-b border-[var(--deshazo-border)] px-5 py-4">
        <h2 id={titleId} className="text-xl font-black">Default Labor Sell Rate</h2>
        <button type="button" className={button} onClick={() => dialog.current?.close()}>Close</button>
      </header>
      <form onSubmit={save} className="space-y-4 p-5">
        <ProfileBranchPicker label="Branch" single value={branches} disabled={saving}
          onChange={(next) => {
            if (next[0] === branch) return
            setBranches(next)
            setRate(null)
            setError('')
            setMessage('')
          }} />
        {branch && rate === null && !error && <p role="status">Loading rate…</p>}
        {rate !== null && (
          <>
            <div className="space-y-1">
              <label htmlFor={`${titleId}-rate`} className="block text-sm font-bold">Labor sell rate ($/hr)</label>
              <input id={`${titleId}-rate`} type="text" inputMode="decimal" value={rate} placeholder="125.00"
                aria-describedby={`${titleId}-help`} disabled={saving}
                onChange={(event) => {
                  setRate(event.currentTarget.value)
                  setMessage('')
                }}
                className="w-full rounded-lg border border-[var(--deshazo-border)] px-3 py-2 text-sm" />
              <p id={`${titleId}-help`} className="text-sm text-slate-600">Applies to new inspection quotes. Leave blank to use $125/hr.</p>
            </div>
            <button type="submit" className={button} disabled={saving}>{saving ? 'Saving…' : 'Save rate'}</button>
          </>
        )}
        {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
        {message && <p role="status" className="text-sm">{message}</p>}
      </form>
    </dialog>
  )
}
