/// <reference types="vite/client" />

import type { TerraEditAPI, TestAPI } from '../../types/api'

declare global {
  interface Window {
    api: TerraEditAPI
    testAPI?: TestAPI
  }
}
