import { useEffect, useId, useRef, useState } from 'react'
import { defaultInspectionBranchNotes } from '../lib/defaultInspectionBranchNotes'
import { getQuoteBranchNotes, setQuoteBranchNotes, type BranchNotes } from '../lib/quoteUserRoles'
import { ProfileBranchPicker } from './ProfileBranchPicker'

const fields = [
  { key: 'frequent', label: 'Frequent inspections', fallback: defaultInspectionBranchNotes['frequent-inspections'] },
  { key: 'periodic', label: 'Periodic inspections', fallback: defaultInspectionBranchNotes['periodic-inspections'] },
] as const
const button = 'rounded-lg border border-[var(--deshazo-border)] bg-white px-3 py-2 text-sm font-bold text-[var(--deshazo-blue)] hover:bg-[var(--deshazo-surface)] disabled:opacity-50'

export default function QuoteDefaultNotes({ onClose }: { onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null)
  const titleId = useId()
  const [source, setSource] = useState<string[]>([])
  const [targets, setTargets] = useState<string[]>([])
  const [notes, setNotes] = useState<BranchNotes | null>(null)
  const [saving, setSaving] = useState(false)
  const [message, setMessage] = useState('')
  const [error, setError] = useState('')
  const branch = source[0]

  useEffect(() => {
    const element = dialog.current
    if (element && !element.open) element.showModal()
  }, [])

  useEffect(() => {
    if (!branch) return
    let active = true
    getQuoteBranchNotes(branch).then((saved) => {
      if (active) setNotes(saved ?? { frequent: null, periodic: null })
    }).catch((failure: Error) => {
      if (active) setError(failure.message)
    })
    return () => { active = false }
  }, [branch])

  async function save() {
    if (!notes || targets.length === 0) return
    setSaving(true)
    setMessage('')
    setError('')
    try {
      await setQuoteBranchNotes(targets, notes)
      setMessage('Default notes saved.')
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : 'Unable to save default notes.')
    } finally {
      setSaving(false)
    }
  }

  return (
    <dialog ref={dialog} aria-labelledby={titleId} onClose={onClose}
      className="fixed inset-0 m-auto max-h-[85vh] w-[min(42rem,calc(100%-2rem))] overflow-y-auto rounded-2xl border border-[var(--deshazo-border)] bg-white p-0 text-[var(--deshazo-text)] shadow-xl backdrop:bg-slate-900/50">
      <header className="flex items-center justify-between gap-4 border-b border-[var(--deshazo-border)] px-5 py-4">
        <h2 id={titleId} className="text-xl font-black">Default Notes</h2>
        <button type="button" className={button} onClick={() => dialog.current?.close()}>Close</button>
      </header>
      <div className="space-y-4 p-5">
        <ProfileBranchPicker label="Load notes from branch" single value={source} disabled={saving}
          onChange={(branches) => {
            setSource(branches)
            setTargets(branches)
            setNotes(null)
            setError('')
            setMessage('')
          }} />
        {branch && !notes && !error && <p role="status">Loading notes…</p>}
        {notes && (
          <>
            {fields.map(({ key, label, fallback }) => (
              <div key={key} className="space-y-1">
                <label htmlFor={`${titleId}-${key}`} className="block text-sm font-bold">{label}</label>
                <textarea id={`${titleId}-${key}`} rows={5} maxLength={10000} disabled={saving}
                  value={notes[key] ?? fallback}
                  onChange={(event) => setNotes({ ...notes, [key]: event.currentTarget.value })}
                  className="w-full rounded-lg border border-[var(--deshazo-border)] p-2 text-sm" />
                <button type="button" className={button} disabled={saving || notes[key] === null}
                  onClick={() => setNotes({ ...notes, [key]: null })}>Use built-in text</button>
              </div>
            ))}
            <ProfileBranchPicker label="Apply notes to branches" value={targets} disabled={saving} onChange={setTargets} />
            <button type="button" className={button} disabled={saving || targets.length === 0} onClick={() => void save()}>
              {saving ? 'Saving…' : 'Save default notes'}
            </button>
          </>
        )}
        {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
        {message && <p role="status" className="text-sm">{message}</p>}
      </div>
    </dialog>
  )
}
