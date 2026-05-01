import Image from 'next/image'

export default function Loading() {
  return (
    <div className="min-h-screen bg-gray-50 dark:bg-gray-900 flex items-center justify-center">
      <div className="text-center space-y-4">
        <Image
          src="/gridasset-logo.png"
          alt="GridAsset"
          width={48}
          height={48}
          className="mx-auto animate-pulse rounded-md"
        />
        <div className="space-y-2">
          <div className="h-3 bg-gray-200 dark:bg-gray-700 rounded-full w-40 mx-auto animate-pulse" />
          <div className="h-3 bg-gray-200 dark:bg-gray-700 rounded-full w-28 mx-auto animate-pulse" />
        </div>
        <p className="text-sm text-gray-400 dark:text-gray-500">Loading…</p>
      </div>
    </div>
  )
}
