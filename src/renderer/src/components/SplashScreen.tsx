export function SplashScreen({
  theme = 'dark',
  subtitle = 'Starting terrain editor...',
}: {
  theme?: 'light' | 'dark'
  subtitle?: string
}): React.JSX.Element {
  return (
    <div
      data-testid="splash-screen"
      className={
        theme === 'dark'
          ? 'flex h-screen items-center justify-center bg-gradient-to-br from-slate-950 via-slate-900 to-slate-950'
          : 'flex h-screen items-center justify-center bg-gradient-to-br from-[#edf1f6] via-white to-[#e6ecf4]'
      }
    >
      <div className="flex flex-col items-center gap-6">
        <div data-testid="loading-spinner" className="relative">
          <div
            className={
              theme === 'dark'
                ? 'h-16 w-16 animate-spin rounded-full border-4 border-blue-500 border-t-transparent'
                : 'h-16 w-16 animate-spin rounded-full border-4 border-[#3d5a80] border-t-transparent'
            }
          />
          <div
            className={
              theme === 'dark'
                ? 'animation-delay-150 absolute inset-0 h-16 w-16 animate-spin rounded-full border-4 border-indigo-500 border-b-transparent opacity-50'
                : 'animation-delay-150 absolute inset-0 h-16 w-16 animate-spin rounded-full border-4 border-[#5c7aa5] border-b-transparent opacity-50'
            }
          />
        </div>
        <div className="text-center">
          <h1
            className={
              theme === 'dark'
                ? 'mb-2 text-2xl font-bold text-white'
                : 'mb-2 text-2xl font-bold text-[#1a1d24]'
            }
          >
            TerraEdit
          </h1>
          <p className={theme === 'dark' ? 'text-sm text-slate-400' : 'text-sm text-[#5c6370]'}>
            {subtitle}
          </p>
        </div>
      </div>
    </div>
  )
}
