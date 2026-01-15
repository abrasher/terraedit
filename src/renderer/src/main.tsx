import './index.css'

import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import App from './App'
import { AppQueryClientProvider } from './lib/query-client'

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <AppQueryClientProvider>
      <App />
    </AppQueryClientProvider>
  </StrictMode>
)
