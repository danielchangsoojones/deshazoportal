import { useEffect, useMemo, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { supabase, isConfigured, getCurrentSupabaseUser } from '../lib/supabase'
import { usePortalMenu } from '../lib/usePortalMenu'
import DNumberSearchBar from '../components/DNumberSearchBar'
import ProfileMenu from '../components/ProfileMenu'
import { DeveloperBadge, OldDbBadge } from '../components/DeveloperBadge'
import { getUserDisplayName, getUserInitials } from '../lib/userProfile'
import { getCurrentUserTag, type UserTag } from '../lib/userTags'
import { useCustomerPath, useSelectedCustomer } from '../lib/customerRouting'
import type { User } from '@supabase/supabase-js'

const financeReleasedCustomers = new Set(['wabash', 'o-neal-steel', 'oneal-steel'])
const financeReleasedCards = new Set(['Spend', 'Location Comparison'])

const portalCards = [
  {
    eyebrow: 'Service',
    title: 'Open Risk Items',
    description: 'See all open risks that are currently outstanding, categorized from high to low priority.',
    href: '/asset-fleet-assets?view=open-risk',
  },
  {
    eyebrow: 'Assets',
    title: 'Asset Fleet',
    description: 'See what percentage of your industrial assets have been inspected and which items need attention.',
    href: '/asset-fleet',
  },
  {
    eyebrow: 'Assets',
    title: 'Asset Cross-Reference',
    description: 'Search Wabash equipment IDs by plant and connect them with DeShazo D-numbers.',
    href: '/wabash-asset-cross-reference',
    wabashOnly: true,
  },
  {
    eyebrow: 'Inventory',
    title: 'Spare Hoist Management',
    description: 'Track spare hoists, repair progress, service records, and storage locations.',
    href: '/spare-hoist-management',
    wabashOnly: true,
  },
  {
    eyebrow: 'Analytics',
    title: 'Spend',
    description: 'See an analytical breakdown of your spend regarding parts, labor, and maintenance trends.',
    href: '/spend',
    developerOnly: true,
    oldDb: true,
  },
  {
    eyebrow: 'Analytics',
    title: 'Location Comparison',
    description: 'Compare parts and labor times across different facilities and identify outliers quickly.',
    href: '/location-comparison',
    developerOnly: true,
    oldDb: true,
  },
  {
    eyebrow: 'Service',
    title: 'Customer Quotes',
    description: 'Create and manage quotes for customer service work.',
    href: '/customer-quotes',
    developerOnly: true,
  },
  {
    eyebrow: 'Reports',
    title: 'Custom Reports',
    description: 'Download a csv of the data to use on your own computer.',
    href: '/custom-reports',
  },
  {
    eyebrow: 'Documents',
    title: 'Documents',
    description: 'Open synced DeShazo documents from Supabase and drill into inspection ticket PDFs.',
    href: '/deshazo-work-orders',
  },
  {
    eyebrow: 'Help',
    title: 'Add User',
    description: 'Add new users to the portal and manage who gets access to key operational tools.',
    href: '/add-user',
  },
  {
    eyebrow: 'Help',
    title: 'Contact Us',
    description: 'Contact our team for any additional feature requests, product questions, or portal support.',
    href: '/contact-us',
  },
]

export default function Dashboard() {
  const [user, setUser] = useState<User | null>(null)
  const [userTag, setUserTag] = useState<UserTag | null>(null)
  const { menuOpen, setMenuOpen } = usePortalMenu(false)
  const navigate = useNavigate()
  const customerPath = useCustomerPath()
  const selectedCustomer = useSelectedCustomer()
  const isFinanceReleased = financeReleasedCustomers.has(selectedCustomer)

  const visiblePortalCards = useMemo(
    () =>
      portalCards
        .filter((card) => !('wabashOnly' in card && card.wabashOnly && selectedCustomer !== 'wabash'))
        .map((card) => {
          if (!isFinanceReleased || !financeReleasedCards.has(card.title)) return card
          return { ...card, developerOnly: false, oldDb: false }
        })
        .filter((card) => userTag === 'developer' || !card.developerOnly),
    [isFinanceReleased, selectedCustomer, userTag],
  )

  const menuItems = useMemo(
    () => [
      { label: 'Home', active: true, href: '/dashboard', developerOnly: false, oldDb: false },
      ...visiblePortalCards.map((card) => ({
        label: card.title,
        active: false,
        href: customerPath(card.href),
        developerOnly: card.developerOnly,
        oldDb: card.oldDb,
      })),
    ],
    [customerPath, visiblePortalCards],
  )

  useEffect(() => {
    if (!isConfigured || !supabase) {
      navigate(customerPath('/login'))
      return
    }
    getCurrentSupabaseUser().then(async (nextUser) => {
      if (!nextUser) {
        navigate(customerPath('/login'))
      } else {
        const nextUserTag = await getCurrentUserTag(nextUser.id).catch(() => null)
        setUserTag(nextUserTag)
        setUser(nextUser)
      }
    }).catch(() => {
      navigate(customerPath('/login'))
    })
  }, [customerPath, navigate])

  // Open Risk Items and Asset Fleet are the slowest pages to open cold. Once the
  // Dashboard is up, load their code and first screen of data in the
  // background, so following either card paints from cache.
  useEffect(() => {
    if (!user) return
    let cancelled = false
    const timer = window.setTimeout(() => {
      void import('./AssetFleetAssets')
      void import('./AssetFleet')
      void import('../lib/deshazoOpenRiskSupabase')
        .then(({ prefetchOpenRiskViews }) => {
          if (!cancelled) prefetchOpenRiskViews(user.id, selectedCustomer)
        })
        .catch(() => undefined)
    }, 0)
    return () => {
      cancelled = true
      window.clearTimeout(timer)
    }
  }, [user, selectedCustomer])

  const handleSignOut = async () => {
    if (supabase) await supabase.auth.signOut()
    navigate(customerPath('/login'))
  }

  if (!user) return null

  const fullName = getUserDisplayName(user)
  const initials = getUserInitials(user)

  return (
    <div className="min-h-screen bg-[var(--bg)] text-[var(--deshazo-text)]">
      <header className="sticky top-0 z-40 bg-[var(--deshazo-blue)] px-5 py-3 shadow-sm">
        <div className="flex w-full items-center justify-between gap-4">
          <button
            type="button"
            onClick={() => setMenuOpen((open) => !open)}
            className="inline-flex min-w-[120px] items-center justify-center gap-2 rounded-md border-2 border-white/80 px-6 py-2.5 text-base font-semibold text-white transition hover:bg-white/10"
          >
            <span>Menu</span>
            <span aria-hidden="true" className="text-xs">
              {menuOpen ? '⌃' : '⌄'}
            </span>
          </button>

          <DNumberSearchBar />

          <ProfileMenu user={user} onSignOut={handleSignOut} />
        </div>
      </header>

      <main className="flex w-full items-stretch">
        {menuOpen && (
          <aside className="sticky top-[60px] hidden h-[calc(100vh-60px)] w-[268px] shrink-0 border-r border-[var(--deshazo-border)] bg-white lg:flex lg:flex-col">
            <div className="flex-1 px-4 py-5">
              <div className="rounded-[24px] border border-[var(--deshazo-border)] bg-[var(--deshazo-surface)]/50 p-4">
                <nav className="space-y-2">
                  {menuItems.map((item) =>
                    item.href ? (
                      <Link
                        key={item.label}
                        to={item.href}
                        className={`flex w-full items-center justify-between rounded-xl px-3 py-3 text-left text-[15px] font-medium transition ${
                          item.active
                            ? 'bg-[#dbe5ff] text-[var(--deshazo-text)] shadow-[inset_0_0_0_1px_rgba(47,86,166,0.06)]'
                            : 'text-[rgba(21,24,33,0.7)] hover:bg-white'
                        }`}
                      >
                        <span className="inline-flex min-w-0 items-center gap-2">
                          <span className="truncate">{item.label}</span>
                          {item.developerOnly ? <DeveloperBadge /> : null}
                        </span>
                        <span className="text-[12px] font-semibold text-[rgba(21,24,33,0.4)]" />
                      </Link>
                    ) : (
                      <button
                        key={item.label}
                        type="button"
                        className="flex w-full items-center justify-between rounded-xl px-3 py-3 text-left text-[15px] font-medium text-[rgba(21,24,33,0.7)] transition hover:bg-white"
                      >
                        <span className="inline-flex min-w-0 items-center gap-2">
                          <span className="truncate">{item.label}</span>
                          {item.developerOnly ? <DeveloperBadge /> : null}
                        </span>
                        <span className="text-[12px] font-semibold text-[rgba(21,24,33,0.4)]" />
                      </button>
                    ),
                  )}
                </nav>
              </div>
            </div>

            <div className="border-t border-[var(--deshazo-border)] px-4 py-4">
              <div className="rounded-2xl bg-[var(--deshazo-surface)] px-3 py-3">
                <div className="flex items-center gap-3">
                  <div className="flex h-12 w-12 items-center justify-center rounded-full bg-white text-sm font-extrabold text-[var(--deshazo-blue)] shadow-[0_10px_24px_-18px_rgba(47,86,166,0.45)]">
                    {initials}
                  </div>
                  <div className="min-w-0">
                    <p className="truncate text-[15px] font-bold text-[var(--deshazo-text)]">{fullName}</p>
                    <p className="truncate text-[14px] text-[rgba(21,24,33,0.55)]">{user.email}</p>
                  </div>
                </div>
              </div>
            </div>
          </aside>
        )}

        <section className="min-w-0 flex-1 px-5 py-5 sm:px-8 lg:px-10">
          <div className="mb-8">
            <div className="flex flex-col items-start justify-between gap-5 sm:flex-row sm:items-center">
              <div>
                <div className="text-[36px] font-black uppercase tracking-[-0.04em] text-[#b8bcc8]">
                  DESHA<span className="text-[#f2b43f]">Z</span>O
                </div>
                <p className="text-[13px] font-bold uppercase tracking-[0.02em] text-[#b6b8c2]">
                  Cranes / Service / Automation
                </p>
                <div className="mt-[18px] h-1.5 w-full max-w-[530px] rounded-full bg-[var(--deshazo-blue)]" />
              </div>

            </div>
          </div>

          <section className="grid w-full grid-cols-1 gap-x-8 gap-y-8 md:grid-cols-2 xl:grid-cols-3">
            {visiblePortalCards.map((card) => (
              <article
                key={card.title}
                className="group relative flex min-h-[260px] flex-col overflow-hidden rounded-[26px] border border-[var(--deshazo-border)] bg-[linear-gradient(180deg,rgba(255,255,255,0.8)_0%,var(--deshazo-surface)_100%)] px-6 pb-5 pt-5 text-left shadow-[0_18px_40px_-34px_rgba(47,86,166,0.28)] transition duration-200 hover:-translate-y-1 hover:shadow-[0_26px_48px_-34px_rgba(47,86,166,0.42)]"
              >
                <div className="absolute inset-x-0 top-0 h-1.5 bg-[linear-gradient(90deg,var(--deshazo-blue)_0%,var(--deshazo-blue-soft)_100%)] opacity-90" />
                <div className="mb-4 flex items-center justify-between gap-3 pt-1">
                  <p className="text-[15px] font-bold text-[var(--deshazo-text)]">{card.eyebrow}</p>
                  {card.developerOnly ? (
                    <span className="inline-flex items-center gap-2">
                      <DeveloperBadge />
                      {card.oldDb ? <OldDbBadge /> : null}
                    </span>
                  ) : (
                    <span className="inline-flex rounded-full bg-white px-2.5 py-1 text-[12px] font-semibold text-[var(--deshazo-blue)] shadow-[0_10px_24px_-22px_rgba(47,86,166,0.5)]" />
                  )}
                </div>
                <h2 className="text-[clamp(28px,2.3vw,32px)] font-extrabold leading-[1.08] tracking-[-0.04em] text-[var(--deshazo-text)]">
                  {card.title}
                </h2>
                {/* <p className="mt-4 text-[15px] font-bold text-[var(--deshazo-blue-soft)]">Description</p> */}
                <p className="mt-2 max-w-[34ch] text-base leading-7 text-[rgba(21,24,33,0.9)]">
                  {card.description}
                </p>
                <div className="mt-auto flex items-end justify-end gap-4 pt-8">
                  {card.href ? (
                    <Link
                      className="inline-flex items-center gap-2 rounded-full bg-white px-4 py-2 text-[15px] font-bold text-[var(--deshazo-blue)] no-underline shadow-[0_10px_24px_-20px_rgba(47,86,166,0.45)] transition group-hover:gap-3"
                      to={customerPath(card.href)}
                    >
                      <span>Open</span>
                      <span aria-hidden="true">→</span>
                    </Link>
                  ) : (
                    <button
                      type="button"
                      className="inline-flex items-center gap-2 rounded-full bg-white px-4 py-2 text-[15px] font-bold text-[var(--deshazo-blue)] shadow-[0_10px_24px_-20px_rgba(47,86,166,0.45)] transition group-hover:gap-3"
                    >
                      <span>Open</span>
                      <span aria-hidden="true">→</span>
                    </button>
                  )}
                </div>
              </article>
            ))}
          </section>
        </section>
      </main>
    </div>
  )
}
