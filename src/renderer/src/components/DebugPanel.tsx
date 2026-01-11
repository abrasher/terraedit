import { Button } from './ui/button'

interface DebugPanelProps {
  onLoadTerrain: () => Promise<void>
  isLoading: boolean
}

export function DebugPanel({
  onLoadTerrain,
  isLoading,
}: DebugPanelProps): React.JSX.Element | null {
  if (!import.meta.env.DEV) {
    return null
  }

  return (
    <div className="bg-background absolute bottom-4 left-4 z-50 flex flex-col rounded-md border border-yellow-500/50 p-1 shadow-xl backdrop-blur-md">
      <Button
        variant="outline"
        size="sm"
        className="h-7 border-yellow-500/50 bg-transparent px-2 font-mono text-[10px] text-yellow-500 hover:bg-yellow-500/20"
        onClick={() => void onLoadTerrain()}
        disabled={isLoading}
      >
        {isLoading ? 'LOADING...' : 'LOAD TERRAIN.TIF'}
      </Button>
    </div>
  )
}
