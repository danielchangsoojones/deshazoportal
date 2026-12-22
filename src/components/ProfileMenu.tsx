import { useEffect, useId, useRef, useState } from 'react'
import type { User } from '@supabase/supabase-js'
import { ProfileBranchPicker } from './ProfileBranchPicker'
import QuoteDefaultNotes from './QuoteDefaultNotes'
import QuoteLaborSellRate from './QuoteLaborSellRate'
import QuoteUsersAndRoles from './QuoteUsersAndRoles'
import { setOwnQuoteBranches, canSelfAssignQuoteBranches, getOwnQuoteRole, getQuoteUserBranches } from '../lib/quoteUserRoles'
import {
  getCurrentUserProfile,
  getDefaultUserProfile,
  getUserDisplayName,
  getUserInitials,
  saveCurrentUserProfile,
  maxJobTitleLength,
  type UserProfile,
} from '../lib/userProfile'

const quoteWalkthroughUrl = 'https://www.loom.com/share/8be1a396a8a84fe1b06e6e1fbf6cb2aa'

type ProfileMenuProps = {
  user: User
  onSignOut: () => void | Promise<void>
  onAssignedBranchesUpdated?: (branches: string[]) => void
  onProfileUpdated?: (profile: UserProfile) => void
  tone?: 'blue' | 'light'
  showAssignedBranches?: boolean
  showQuoteUserRoles?: boolean
  promptForBranches?: boolean
}

function AssignedBranches({ branches, loadFailed }: { branches: string[] | null; loadFailed: boolean }) {
  const status = loadFailed
    ? 'Unable to load assigned branches.'
    : branches === null
      ? 'Loading branches…'
      : 'No branches assigned.'

  return (
    <section aria-label="Assigned branches" className="space-y-1.5">
      <h3 className="text-[11px] font-black uppercase tracking-[0.08em] text-[rgba(21,24,33,0.58)]">
        Assigned branches
      </h3>
      <div aria-live="polite">
        {branches?.length ? (
          <ul className="flex flex-wrap gap-1.5">
            {branches.map((branch) => (
              <li key={branch} className="break-all rounded-lg bg-[var(--deshazo-surface)] px-2.5 py-1 font-semibold">
                {branch}
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-[rgba(21,24,33,0.72)]">{status}</p>
        )}
      </div>
    </section>
  )
}

export default function ProfileMenu({
  user,
  onSignOut,
  onProfileUpdated,
  onAssignedBranchesUpdated,
  tone = 'blue',
  showAssignedBranches = false,
  showQuoteUserRoles = false,
  promptForBranches = false,
}: ProfileMenuProps) {
  const [open, setOpen] = useState(false)
  const [managerId, setManagerId] = useState<string | null>(null)
  const [userRolesOpen, setUserRolesOpen] = useState(false)
  const [defaultNotesOpen, setDefaultNotesOpen] = useState(false)
  const [laborSellRateOpen, setLaborSellRateOpen] = useState(false)
  const [dismissedBranchPrompt, setDismissedBranchPrompt] = useState<string | null>(null)
  const [branchEditorOpen, setBranchEditorOpen] = useState(false)
  const branchEditorId = useId()
  const [draftBranches, setDraftBranches] = useState<string[] | null>(null)
  const [branchesSaving, setBranchesSaving] = useState(false)
  const [branchSaveError, setBranchSaveError] = useState('')
  const branchPrompt = useRef<HTMLDialogElement>(null)
  const [eligibleBranchUserId, setEligibleBranchUserId] = useState<string | null>(null)
  const canEditBranches = eligibleBranchUserId === user.id
  const showBranchPrompt = canEditBranches && promptForBranches && dismissedBranchPrompt !== user.id && !open
  const [editing, setEditing] = useState(false)
  const [profile, setProfile] = useState<UserProfile>(() => getDefaultUserProfile(user))
  const [draftProfile, setDraftProfile] = useState(() => ({
    name: profile.name,
    email: profile.email,
    phone: profile.phone,
    jobTitle: profile.jobTitle,
  }))
  const [profileLoading, setProfileLoading] = useState(false)
  const [branchLookup, setBranchLookup] = useState<{ userId: string; branches: string[] | null } | null>(null)
  const currentBranchLookup = branchLookup?.userId === user.id ? branchLookup : null
  const branches = currentBranchLookup?.branches ?? null
  const selectedBranches = draftBranches ?? branches ?? []
  const showBranchEditor = showAssignedBranches && canEditBranches && branchEditorOpen
  const branchLoadFailed = currentBranchLookup !== null && branches === null
  const [profileSaving, setProfileSaving] = useState(false)
  const [profileMessage, setProfileMessage] = useState('')
  const menuRef = useRef<HTMLDivElement | null>(null)
  const onProfileUpdatedRef = useRef(onProfileUpdated)
  const fullName = profile.name || getUserDisplayName(user)
  const initials = getUserInitials({ ...user, user_metadata: { ...user.user_metadata, full_name: fullName } })
  const photoUrl =
    user.user_metadata?.avatar_url ||
    user.user_metadata?.picture ||
    user.user_metadata?.photo_url ||
    ''

  useEffect(() => {
    let active = true
    setProfileLoading(true)
    setProfileMessage('')

    getCurrentUserProfile(user)
      .then((savedProfile) => {
        if (!active) return
        setProfile(savedProfile)
        setDraftProfile({
          name: savedProfile.name,
          email: savedProfile.email,
          phone: savedProfile.phone,
          jobTitle: savedProfile.jobTitle,
        })
        onProfileUpdatedRef.current?.(savedProfile)
      })
      .catch((error) => {
        if (!active) return
        setProfileMessage(error instanceof Error ? error.message : 'Unable to load profile.')
      })
      .finally(() => {
        if (active) setProfileLoading(false)
      })

    return () => {
      active = false
    }
  }, [user])

  useEffect(() => {
    if (!open || !showQuoteUserRoles) return

    let active = true
    getOwnQuoteRole().then((role) => {
      if (active) setManagerId(role === 'manager' ? user.id : null)
    }).catch(() => {
      if (active) setManagerId(null)
    })
    return () => { active = false }
  }, [open, showQuoteUserRoles, user.id])

  useEffect(() => {
    if (!open || !showAssignedBranches) return

    let active = true
    getQuoteUserBranches(user.id)
      .then((assignedBranches) => {
        if (active) setBranchLookup({ userId: user.id, branches: assignedBranches })
      })
      .catch(() => {
        if (active) setBranchLookup({ userId: user.id, branches: null })
      })

    return () => {
      active = false
    }
  }, [open, showAssignedBranches, user.id])

  useEffect(() => {
    onProfileUpdatedRef.current = onProfileUpdated
  }, [onProfileUpdated])

  useEffect(() => {
    if (!open) return

    const handlePointerDown = (event: PointerEvent) => {
      if (!menuRef.current?.contains(event.target as Node)) setOpen(false)
    }
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setOpen(false)
    }

    document.addEventListener('pointerdown', handlePointerDown)
    document.addEventListener('keydown', handleKeyDown)

    return () => {
      document.removeEventListener('pointerdown', handlePointerDown)
      document.removeEventListener('keydown', handleKeyDown)
    }
  }, [open])

  useEffect(() => {
    if (!profileMessage) return

    const timeoutId = window.setTimeout(() => {
      setProfileMessage('')
    }, 3000)

    return () => window.clearTimeout(timeoutId)
  }, [profileMessage])

  useEffect(() => {
    if (!promptForBranches && (!open || !showAssignedBranches)) return
    let active = true
    canSelfAssignQuoteBranches()
      .then((eligible) => {
        if (active) setEligibleBranchUserId(eligible ? user.id : null)
      })
      .catch(() => {
        if (active) setEligibleBranchUserId(null)
      })
    return () => { active = false }
  }, [open, promptForBranches, showAssignedBranches, user.id])

  useEffect(() => {
    const dialog = branchPrompt.current
    if (showBranchPrompt && dialog && !dialog.open) dialog.showModal()
  }, [showBranchPrompt])

  const saveOwnBranches = async () => {
    setBranchesSaving(true)
    setBranchSaveError('')
    try {
      const saved = await setOwnQuoteBranches(selectedBranches)
      setBranchLookup({ userId: user.id, branches: saved })
      setDraftBranches(null)
      setBranchEditorOpen(false)
      onAssignedBranchesUpdated?.(saved)
      setProfileMessage('Quoting branches saved.')
    } catch (error) {
      setBranchSaveError(error instanceof Error ? error.message : 'Unable to save quoting branches.')
    } finally {
      setBranchesSaving(false)
    }
  }

  const openEditor = () => {
    setDraftProfile({
      name: profile.name,
      email: profile.email,
      phone: profile.phone,
      jobTitle: profile.jobTitle,
    })
    setProfileMessage('')
    setEditing(true)
  }

  const saveProfile = async () => {
    setProfileSaving(true)
    setProfileMessage('')

    try {
      const savedProfile = await saveCurrentUserProfile(user, draftProfile)
      setProfile(savedProfile)
      setDraftProfile({
        name: savedProfile.name,
        email: savedProfile.email,
        phone: savedProfile.phone,
        jobTitle: savedProfile.jobTitle,
      })
      setEditing(false)
      setProfileMessage('Profile saved.')
      onProfileUpdatedRef.current?.(savedProfile)
    } catch (error) {
      setProfileMessage(error instanceof Error ? error.message : 'Unable to save profile.')
    } finally {
      setProfileSaving(false)
    }
  }

  const buttonClassName =
    tone === 'light'
      ? 'border-white/30 bg-white/15 text-white hover:bg-white/25'
      : 'border-white/80 bg-white text-[var(--deshazo-blue)] hover:bg-white/90'

  return (
    <div ref={menuRef} className="relative flex justify-end">
      {showBranchPrompt && (
        <dialog
          ref={branchPrompt}
          aria-label="Add your quoting branches"
          onClose={() => setDismissedBranchPrompt(user.id)}
          className="fixed inset-0 m-auto w-[min(28rem,calc(100%-2rem))] rounded-2xl bg-white p-6 text-[var(--deshazo-text)] shadow-xl backdrop:bg-slate-900/50"
        >
          <h2 className="text-xl font-black">Add your quoting branches</h2>
          <p className="mt-2 text-sm">Choose your branches to see their quotes.</p>
          <div className="mt-5 flex flex-wrap justify-end gap-2">
            <button type="button" className="rounded-lg border border-[var(--deshazo-border)] px-3 py-2 text-sm font-bold"
              onClick={() => branchPrompt.current?.close()}>Later</button>
            <button type="button" className="rounded-lg bg-[var(--deshazo-blue)] px-3 py-2 text-sm font-bold text-white"
              onClick={() => {
                branchPrompt.current?.close()
                setDismissedBranchPrompt(user.id)
                setBranchLookup(null)
                setEditing(false)
                setBranchEditorOpen(true)
                setOpen(true)
              }}>Add branches</button>
          </div>
        </dialog>
      )}
      <button
        type="button"
        onClick={() => {
          if (!open) {
            setBranchLookup(null)
            setBranchEditorOpen(false)
            setDraftBranches(null)
            setBranchSaveError('')
          }
          setOpen(!open)
        }}
        className={`inline-flex h-11 w-11 items-center justify-center overflow-hidden rounded-full border-2 text-sm font-black shadow-[0_10px_24px_-18px_rgba(17,24,39,0.5)] transition ${buttonClassName}`}
        aria-expanded={open}
        aria-label="Open profile menu"
      >
        {photoUrl ? (
          <img src={photoUrl} alt="" className="h-full w-full object-cover" referrerPolicy="no-referrer" />
        ) : (
          <span>{initials}</span>
        )}
      </button>

      {open && (
        <div className="absolute right-0 top-[calc(100%+0.75rem)] z-50 w-[min(22rem,calc(100vw-2rem))] overflow-hidden rounded-2xl border border-[var(--deshazo-border)] bg-white text-[var(--deshazo-text)] shadow-[0_24px_70px_-38px_rgba(17,24,39,0.45)]">
          <div className="border-b border-[var(--deshazo-border)] bg-[var(--deshazo-surface)] px-4 py-4">
            <div className="flex items-center gap-3">
              <div className="flex h-14 w-14 shrink-0 items-center justify-center overflow-hidden rounded-full bg-white text-base font-black text-[var(--deshazo-blue)] shadow-[0_10px_24px_-18px_rgba(47,86,166,0.45)]">
                {photoUrl ? (
                  <img src={photoUrl} alt="" className="h-full w-full object-cover" referrerPolicy="no-referrer" />
                ) : (
                  <span>{initials}</span>
                )}
              </div>
              <div className="min-w-0">
                <p className="truncate text-base font-black">{fullName}</p>
                {profile.jobTitle && <p className="truncate text-sm">{profile.jobTitle}</p>}
                <p className="truncate text-sm font-semibold text-[rgba(21,24,33,0.58)]">{profile.email || user.email}</p>
              </div>
            </div>
          </div>

          <div className="space-y-3 px-4 py-4 text-sm">
            {showAssignedBranches && (!showBranchEditor || branches === null) && (
              <AssignedBranches branches={branches} loadFailed={branchLoadFailed} />
            )}
            {showAssignedBranches && canEditBranches && (
              <button
                type="button"
                aria-expanded={showBranchEditor}
                aria-controls={showBranchEditor ? branchEditorId : undefined}
                disabled={branchesSaving}
                onClick={() => {
                  setBranchEditorOpen(!branchEditorOpen)
                  setDraftBranches(null)
                  setBranchSaveError('')
                }}
                className="w-full rounded-xl border border-[var(--deshazo-border)] bg-white px-4 py-2.5 text-sm font-black text-[var(--deshazo-blue)] hover:bg-[var(--deshazo-surface)] disabled:opacity-50"
              >
                Branches
              </button>
            )}
            {showBranchEditor && (
              <div id={branchEditorId} className="space-y-2">
                {branches !== null && (
                  <>
                    <ProfileBranchPicker label="Quoting branches" value={selectedBranches} disabled={branchesSaving}
                      onChange={setDraftBranches} />
                    <button type="button" onClick={saveOwnBranches} disabled={branchesSaving || draftBranches === null || selectedBranches.length === 0}
                      className="rounded-lg border border-[var(--deshazo-border)] px-3 py-2 font-bold text-[var(--deshazo-blue)] disabled:opacity-50">
                      {branchesSaving ? 'Saving branches…' : 'Save branches'}
                    </button>
                    {branchSaveError && <p role="alert" className="text-red-700">{branchSaveError}</p>}
                  </>
                )}
              </div>
            )}
            {editing ? (
              <div className="space-y-3">
                {[
                  ['name', 'Name', draftProfile.name],
                  ['email', 'Email', draftProfile.email],
                  ['phone', 'Phone number', draftProfile.phone],
                  ['jobTitle', 'Job title', draftProfile.jobTitle],
                ].map(([field, label, value]) => (
                  <label key={field} className="block">
                    <span className="text-[11px] font-black uppercase tracking-[0.08em] text-[rgba(21,24,33,0.45)]">{label}</span>
                    <input
                      type={field === 'email' ? 'email' : 'text'}
                      value={value}
                      maxLength={field === 'jobTitle' ? maxJobTitleLength : undefined}
                      onChange={(event) => {
                        const nextValue = event.currentTarget.value
                        setDraftProfile((currentDraft) => ({ ...currentDraft, [field]: nextValue }))
                      }}
                      className="mt-1 h-10 w-full rounded-xl border border-[var(--deshazo-border)] bg-white px-3 text-sm font-bold text-[var(--deshazo-text)] outline-none transition focus:border-[var(--deshazo-blue)] focus:ring-4 focus:ring-[rgba(47,86,166,0.12)]"
                    />
                  </label>
                ))}
                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={saveProfile}
                    disabled={profileSaving}
                    className="inline-flex flex-1 items-center justify-center rounded-xl bg-[var(--deshazo-blue)] px-4 py-2.5 text-sm font-black text-white transition hover:bg-[var(--deshazo-blue-deep)] disabled:cursor-not-allowed disabled:opacity-60"
                  >
                    {profileSaving ? 'Saving...' : 'Save profile'}
                  </button>
                  <button
                    type="button"
                    onClick={() => setEditing(false)}
                    className="inline-flex items-center justify-center rounded-xl border border-[var(--deshazo-border)] bg-white px-4 py-2.5 text-sm font-black text-[var(--deshazo-blue)] transition hover:bg-[var(--deshazo-surface)]"
                  >
                    Cancel
                  </button>
                </div>
              </div>
            ) : (
              <>
                <button
                  type="button"
                  onClick={openEditor}
                  disabled={profileLoading}
                  className="inline-flex w-full items-center justify-center rounded-xl bg-[var(--deshazo-blue)] px-4 py-2.5 text-sm font-black text-white shadow-[0_10px_24px_-20px_rgba(47,86,166,0.45)] transition hover:bg-[var(--deshazo-blue-deep)] disabled:cursor-not-allowed disabled:opacity-60"
                >
                  Edit profile
                </button>
              </>
            )}
            {showAssignedBranches && !editing && (
              <a
                href={quoteWalkthroughUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="block w-full rounded-xl border border-[var(--deshazo-border)] bg-white px-4 py-2.5 text-center text-sm font-black text-[var(--deshazo-blue)] hover:bg-[var(--deshazo-surface)]"
              >
                Walkthrough Video
              </a>
            )}
            {showQuoteUserRoles && managerId === user.id && !editing && (
              <button
                type="button"
                onClick={() => setUserRolesOpen(true)}
                className="w-full rounded-xl border border-[var(--deshazo-border)] bg-white px-4 py-2.5 text-sm font-black text-[var(--deshazo-blue)] hover:bg-[var(--deshazo-surface)]"
              >
                Users and Roles
              </button>
            )}
            {showQuoteUserRoles && managerId === user.id && !editing && (
              <button
                type="button"
                onClick={() => setDefaultNotesOpen(true)}
                className="w-full rounded-xl border border-[var(--deshazo-border)] bg-white px-4 py-2.5 text-sm font-black text-[var(--deshazo-blue)] hover:bg-[var(--deshazo-surface)]"
              >
                Default Notes
              </button>
            )}
            {showQuoteUserRoles && managerId === user.id && !editing && (
              <button
                type="button"
                onClick={() => setLaborSellRateOpen(true)}
                className="w-full rounded-xl border border-[var(--deshazo-border)] bg-white px-4 py-2.5 text-sm font-black text-[var(--deshazo-blue)] hover:bg-[var(--deshazo-surface)]"
              >
                Default Labor Sell Rate
              </button>
            )}
            {profileMessage ? (
              <p className="rounded-xl border border-[var(--deshazo-border)] bg-[var(--deshazo-surface)] px-3 py-2 text-xs font-bold text-[rgba(21,24,33,0.72)]">
                {profileMessage}
              </p>
            ) : null}
            <button
              type="button"
              onClick={onSignOut}
              className="inline-flex w-full items-center justify-center rounded-xl border border-[var(--deshazo-border)] bg-white px-4 py-2.5 text-sm font-black text-[var(--deshazo-blue)] shadow-[0_10px_24px_-20px_rgba(47,86,166,0.45)] transition hover:bg-[var(--deshazo-surface)]"
            >
              Sign out
            </button>
          </div>
        </div>
      )}
      {laborSellRateOpen && managerId === user.id && <QuoteLaborSellRate onClose={() => setLaborSellRateOpen(false)} />}
      {defaultNotesOpen && managerId === user.id && <QuoteDefaultNotes onClose={() => setDefaultNotesOpen(false)} />}
      {userRolesOpen && managerId === user.id && (
        <QuoteUsersAndRoles currentUserId={user.id} onBranchesSaved={(branches) => {
          setBranchLookup({ userId: user.id, branches })
          onAssignedBranchesUpdated?.(branches)
        }} onClose={() => setUserRolesOpen(false)} />
      )}
    </div>
  )
}
