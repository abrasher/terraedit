import React from 'react'

interface MapToolbarProps {
  children: React.ReactNode
}

/**
 * MapToolbar - Fixed toolbar at top of map view
 * Contains map-level controls like elevation status
 */
export default function MapToolbar({ children }: MapToolbarProps) {
  return (
    <div className="absolute top-4 left-4 right-4 z-10 flex items-center justify-between pointer-events-none">
      <div className="pointer-events-auto">
        {children}
      </div>
    </div>
  )
}
