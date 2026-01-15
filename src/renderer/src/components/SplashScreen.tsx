export function SplashScreen({
  subtitle = 'Starting terrain editor...',
}: {
  subtitle?: string
}): React.JSX.Element {
  return (
    <div
      data-testid="splash-screen"
      className="flex h-screen items-center justify-center bg-gradient-to-br from-slate-950 via-slate-900 to-slate-950"
    >
      <div className="flex flex-col items-center gap-6">
        <div data-testid="loading-spinner" className="relative">
          <div className="h-16 w-16 animate-spin rounded-full border-4 border-blue-500 border-t-transparent" />
          <div className="animation-delay-150 absolute inset-0 h-16 w-16 animate-spin rounded-full border-4 border-indigo-500 border-b-transparent opacity-50" />
        </div>
        <div className="text-center">
          <h1 className="mb-2 text-2xl font-bold text-white">TerraEdit</h1>
          <p className="text-sm text-slate-400">{subtitle}</p>
        </div>
      </div>
    </div>
  )
}
