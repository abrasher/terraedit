import { useState } from 'react'

function Versions(): React.JSX.Element {
  const [versions] = useState(() => window.api.getRuntimeVersions())
  const electronVersion = versions.electron ?? 'unknown'
  const chromeVersion = versions.chrome ?? 'unknown'
  const nodeVersion = versions.node ?? 'unknown'

  return (
    <ul className="versions">
      <li className="electron-version">Electron v{electronVersion}</li>
      <li className="chrome-version">Chromium v{chromeVersion}</li>
      <li className="node-version">Node v{nodeVersion}</li>
    </ul>
  )
}

export default Versions
