"use client"

import Link from 'next/link'
import Image from 'next/image'

const NAV_ITEMS = [
  { href: '/', label: 'Home' },
  { href: '/dashboard', label: 'Dashboard' },
  { href: '/transactions', label: 'Transactions' },
  { href: '/reports', label: 'Reports' },
  { href: '/settings', label: 'Settings' },
  { href: '/fund-deployer', label: 'Fund Deployer' },
  { href: '/fund-registry', label: 'Fund Registry' },
]

interface Props {
  currentPath: string
  title?: string
  subtitle?: string
  /** When set, Reports is hidden for platform admins. */
  userRole?: string | null
}

export default function AppTopNav({
  currentPath,
  title = 'Navigation',
  subtitle = 'Jump between app pages.',
  userRole,
}: Props) {
  const items =
    userRole === 'admin' ? NAV_ITEMS.filter((item) => item.href !== '/reports') : NAV_ITEMS

  return (
    <div className="bg-white shadow-sm rounded-lg p-4 border border-gray-200">
      <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
        <div className="flex items-center gap-3">
          <Image
            src="/gridasset-logo.png"
            alt="GridAsset"
            width={32}
            height={32}
            className="rounded-sm"
            priority
          />
          <div>
            <div className="text-sm font-semibold text-black">{title}</div>
            <div className="text-xs text-gray-500">{subtitle}</div>
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          {items.map(item => (
            <Link
              key={item.href}
              href={item.href}
              className={`px-3 py-1.5 text-sm border rounded-md transition-colors ${item.href === currentPath ? 'bg-blue-50 border-blue-200 text-blue-700' : 'bg-gray-50 border-gray-200 text-black hover:bg-gray-100'}`}
            >
              {item.label}
            </Link>
          ))}
        </div>
      </div>
    </div>
  )
}
