import { useEffect, useId, useRef, useState } from 'react'
import { useParams } from 'react-router-dom'
import { ProfileBranchPicker } from './ProfileBranchPicker'
import { getQuoteUserBranches, setQuoteUserBranches, listQuoteUsers, setQuoteUserRole, type QuotePortalUser, type QuoteUserRole } from '../lib/quoteUserRoles'

const buttonStyle = 'rounded-lg border border-[var(--deshazo-border)] px-3 py-2 text-sm font-bold text-[var(--deshazo-blue)] hover:bg-[var(--deshazo-surface)]'

export default function QuoteUsersAndRoles({ currentUserId, onBranchesSaved, onClose }: {
  currentUserId: string
  onBranchesSaved: (branches: string[]) => void
  onClose: () => void
}) {
  const dialog = useRef<HTMLDialogElement>(null)
  const titleId = useId()
  const { customer } = useParams()
  const isDeshazoPortal = !customer || customer.toLowerCase() === 'deshazo'
  const [users, setUsers] = useState<QuotePortalUser[] | null>(null)
  const [showAllUsers, setShowAllUsers] = useState(false)
  const [loadError, setLoadError] = useState('')
  const [saveError, setSaveError] = useState('')
  const [savingId, setSavingId] = useState<string | null>(null)
  const [showSignupLink, setShowSignupLink] = useState(false)
  const [branchEditor, setBranchEditor] = useState<{ id: string; branches: string[] | null } | null>(null)
  const [copyStatus, setCopyStatus] = useState('')
  const signupUrl = new URL('/quotelogin', window.location.origin).href
  const visibleUsers = isDeshazoPortal && !showAllUsers
    ? users?.filter((user) => user.email?.trim().toLowerCase().endsWith('@deshazo.com')) ?? []
    : users ?? []

  useEffect(() => {
    const element = dialog.current
    if (element && !element.open) element.showModal()
  }, [])

  useEffect(() => {
    let active = true
    listQuoteUsers().then((rows) => {
      if (active) setUsers(rows)
    }).catch((error: Error) => {
      if (active) setLoadError(error.message)
    })
    return () => { active = false }
  }, [])

  async function changeRole(id: string, role: QuoteUserRole) {
    setSavingId(id)
    setSaveError('')
    try {
      await setQuoteUserRole(id, role)
      setUsers((rows) => rows?.map((row) => row.id === id ? { ...row, role } : row) ?? null)
    } catch (error) {
      setSaveError(error instanceof Error ? error.message : 'Unable to save the role.')
    } finally {
      setSavingId(null)
    }
  }

  async function openBranches(id: string) {
    setSaveError('')
    setBranchEditor({ id, branches: null })
    try {
      const branches = await getQuoteUserBranches(id)
      setBranchEditor((current) => current?.id === id ? { id, branches } : current)
    } catch (error) {
      setBranchEditor(null)
      setSaveError(error instanceof Error ? error.message : 'Unable to load branch assignments.')
    }
  }

  async function saveBranches(id: string, branches: string[]) {
    setSavingId(id)
    setSaveError('')
    try {
      const saved = await setQuoteUserBranches(id, branches)
      if (id === currentUserId) onBranchesSaved(saved)
      setBranchEditor(null)
    } catch (error) {
      setSaveError(error instanceof Error ? error.message : 'Unable to save branch assignments.')
    } finally {
      setSavingId(null)
    }
  }

  async function copySignupLink() {
    try {
      await navigator.clipboard.writeText(signupUrl)
      setCopyStatus('Signup link copied.')
    } catch {
      setCopyStatus('Select and copy the signup link.')
    }
  }

  return (
    <dialog
      ref={dialog}
      aria-labelledby={titleId}
      onClose={onClose}
      className="fixed inset-0 m-auto max-h-[85vh] w-[min(42rem,calc(100%-2rem))] overflow-y-auto rounded-2xl border border-[var(--deshazo-border)] bg-white p-0 text-[var(--deshazo-text)] shadow-xl backdrop:bg-slate-900/50"
    >
      <header className="flex items-center justify-between gap-4 border-b border-[var(--deshazo-border)] px-5 py-4">
        <h2 id={titleId} className="text-xl font-black">Users and Roles</h2>
        <button type="button" className={buttonStyle} onClick={() => dialog.current?.close()}>Close</button>
      </header>
      <div className="space-y-4 px-5 py-4">
        {!loadError && users !== null && (
          <div className="flex flex-wrap gap-2">
            <button type="button" className={buttonStyle} aria-expanded={showSignupLink} onClick={() => setShowSignupLink((shown) => !shown)}>
              Add User
            </button>
            {isDeshazoPortal && (
              <button type="button" className={buttonStyle} onClick={() => setShowAllUsers((shown) => !shown)}>
                {showAllUsers ? 'Show DeShazo users only' : 'See all'}
              </button>
            )}
          </div>
        )}
        {showSignupLink && (
          <div className="space-y-2 rounded-xl bg-[var(--deshazo-surface)] p-3">
            <label htmlFor={`${titleId}-signup`} className="block text-sm font-semibold">Share this signup link. New users start as Employees.</label>
            <div className="flex flex-wrap gap-2">
              <input id={`${titleId}-signup`} readOnly value={signupUrl} onFocus={(event) => event.currentTarget.select()} className="min-w-0 flex-1 rounded-lg border border-[var(--deshazo-border)] bg-white px-3 py-2 text-sm" />
              <button type="button" className={buttonStyle} onClick={copySignupLink}>Copy signup link</button>
            </div>
            <p role="status" className="text-sm">{copyStatus}</p>
          </div>
        )}
        {loadError ? <p role="alert" className="text-sm text-red-700">{loadError}</p> : !users ? <p role="status">Loading users…</p> : visibleUsers.length === 0 ? (
          <p role="status" className="text-sm">
            {isDeshazoPortal && !showAllUsers ? 'No users with a @deshazo.com email.' : 'No users found.'}
          </p>
        ) : (
          <ul className="divide-y divide-[var(--deshazo-border)]">
            {visibleUsers.map((user) => (
              <li key={user.id} className="space-y-3 py-3">
                <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="min-w-0 break-words text-sm">
                  <p className="font-bold">{user.name || user.email || 'Portal user'}{user.id === currentUserId ? ' (you)' : ''}</p>
                  {user.name && user.email && <p>{user.email}</p>}
                </div>
                <div className="flex items-center gap-2">
                <button type="button" className={buttonStyle} disabled={savingId !== null} onClick={() => void openBranches(user.id)}
                  aria-label={`Edit branches for ${user.email || user.name || user.id}`}>
                  Branches
                </button>
                {user.id === currentUserId ? <span className="text-sm font-semibold">Manager</span> : (
                  <select
                    aria-label={`Role for ${user.email || user.name || user.id}`}
                    value={user.role}
                    disabled={savingId !== null}
                    onChange={(event) => void changeRole(user.id, event.currentTarget.value as QuoteUserRole)}
                    className="rounded-lg border border-[var(--deshazo-border)] bg-white px-2 py-2 text-sm disabled:opacity-60"
                  >
                    <option value="employee">Employee</option>
                    <option value="manager">Manager</option>
                  </select>
                )}
                </div>
                </div>
                {branchEditor?.id === user.id && (
                  <div className="space-y-2 rounded-xl bg-[var(--deshazo-surface)] p-3">
                    {branchEditor.branches === null ? <p role="status">Loading branches…</p> : (
                      <>
                        <ProfileBranchPicker value={branchEditor.branches}
                          onChange={(branches) => setBranchEditor({ id: user.id, branches })}
                          disabled={savingId !== null} />
                        <button type="button" className={buttonStyle} disabled={savingId !== null}
                          onClick={() => void saveBranches(user.id, branchEditor.branches ?? [])}>Save branches</button>
                      </>
                    )}
                    <button type="button" className={buttonStyle} disabled={savingId !== null} onClick={() => setBranchEditor(null)}>Cancel</button>
                  </div>
                )}
              </li>
            ))}
          </ul>
        )}
        {savingId && <p role="status" className="text-sm">Saving changes…</p>}
        {saveError && <p role="alert" className="text-sm text-red-700">{saveError}</p>}
      </div>
    </dialog>
  )
}
