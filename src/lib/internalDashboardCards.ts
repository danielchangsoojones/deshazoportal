export const internalDashboardCards = [
  {
    eyebrow: 'Quotes',
    title: 'Quote List',
    description: 'Review imported quote reports, edit saved quote proposals, and refresh synced inspection work.',
    href: '/jobsquotinglist',
  },
  {
    eyebrow: 'Reporting',
    title: 'Quote Analytics',
    description: 'Review won and lost quote results, quoted totals, and amount won across saved quote items.',
    href: '/quote-analytics',
  },
  {
    eyebrow: 'Quotes',
    title: 'Menu',
    menuLabel: 'Menu Settings',
    description: 'Manage quote menu items and customer-specific MSA pricing.',
    href: '/deshazo-internal-dashboard/menu-settings',
  },
  {
    eyebrow: 'Portals',
    title: 'Customer Portals',
    description: 'Search the master customer list and open each customer portal dashboard directly.',
    href: '/customer-portals',
  },
  {
    eyebrow: 'Dev Module',
    title: 'Full Application',
    description: 'Open a blank workspace for full application development.',
    href: '/full-application',
    developerOnly: true,
  },
  {
    eyebrow: 'Demo Module',
    title: 'Full Application - Sample',
    description: 'Explore the complete application with populated local sample data and no DeShazo Connect API dependency.',
    href: '/full-application-sample',
    developerOnly: true,
  },
]

export function getInternalDashboardMenuItems(includeDeveloperOnly = false) {
  return [
    {
      label: 'Internal Dashboard',
      href: '/deshazo-internal-dashboard',
      developerOnly: false,
    },
    ...internalDashboardCards
      .filter((card) => includeDeveloperOnly || !card.developerOnly)
      .map((card) => ({
        label: card.menuLabel ?? card.title,
        href: card.href,
        developerOnly: card.developerOnly,
      })),
  ]
}
