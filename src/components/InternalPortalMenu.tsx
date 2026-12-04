import { useEffect, useState } from 'react'
import { NavLink } from 'react-router-dom'
import type { User } from '@supabase/supabase-js'
import { getInternalDashboardMenuItems } from '../lib/internalDashboardCards'
import { getCurrentUserTag } from '../lib/userTags'
import { DeveloperBadge } from './DeveloperBadge'
import { getUserDisplayName, getUserInitials } from '../lib/userProfile'

export function InternalPortalMenuButton({ open, onToggle }: { open: boolean; onToggle: () => void }) {
  return (
    <button
      type="button"
      aria-expanded={open}
      aria-controls="internal-portal-menu"
      onClick={onToggle}
      className="inline-flex min-w-24 items-center justify-center gap-2 rounded-md border-2 border-current px-4 py-1.5 text-sm font-semibold transition hover:opacity-80"
    >
      Menu <span aria-hidden="true">{open ? '⌃' : '⌄'}</span>
    </button>
  )
}

export function InternalPortalMenu({
  userId,
  developer,
  profile,
  embedded = false,
}: {
  userId?: string
  developer?: boolean
  profile?: User
  embedded?: boolean
}) {
  const [developerUserId, setDeveloperUserId] = useState<string>()
  useEffect(() => {
    if (developer !== undefined || !userId) return
    let active = true
    getCurrentUserTag(userId).then((tag) => {
      if (active) setDeveloperUserId(tag === 'developer' ? userId : undefined)
    }).catch(() => {
      if (active) setDeveloperUserId(undefined)
    })
    return () => { active = false }
  }, [developer, userId])

  const items = getInternalDashboardMenuItems(developer ?? Boolean(userId && userId === developerUserId))
  const navigation = (
      <nav aria-label="Internal portal navigation" className="space-y-2 rounded-[24px] border border-[var(--deshazo-border)] bg-[var(--deshazo-surface)]/50 p-4">
        {items.map((item) => (
          <NavLink
            key={item.href}
            to={item.href}
            end={!item.developerOnly}
            className={({ isActive }) => `flex w-full items-center justify-between gap-2 rounded-xl px-3 py-3 text-left text-[15px] font-medium transition ${
              isActive
                ? 'bg-[#dbe5ff] text-[var(--deshazo-text)] shadow-[inset_0_0_0_1px_rgba(47,86,166,0.06)]'
                : 'text-[rgba(21,24,33,0.7)] hover:bg-white'
            }`}
          >
            <span>{item.label}</span>
            {item.developerOnly && <DeveloperBadge />}
          </NavLink>
        ))}
      </nav>
  )

  if (embedded) return <div id="internal-portal-menu">{navigation}</div>

  return (
    <aside id="internal-portal-menu" className="fixed bottom-0 left-0 top-[60px] z-30 flex w-[268px] shrink-0 flex-col justify-between gap-5 overflow-y-auto border-r border-[var(--deshazo-border)] bg-white px-4 py-5 shadow-lg lg:sticky lg:h-[calc(100dvh-60px)] lg:shadow-none">
      {navigation}
      {profile && (
        <div className="flex items-center gap-3 rounded-2xl bg-[var(--deshazo-surface)] p-3">
          <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-white text-sm font-extrabold text-[var(--deshazo-blue)]">
            {getUserInitials(profile)}
          </div>
          <div className="min-w-0">
            <p className="truncate text-[15px] font-bold">{getUserDisplayName(profile)}</p>
            <p className="truncate text-[14px] text-[rgba(21,24,33,0.55)]">{profile.email}</p>
          </div>
        </div>
      )}
    </aside>
  )
}
