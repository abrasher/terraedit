/**
 * Playwright Global Setup
 *
 * Ensures the Electron app and Rust backend are built before E2E tests run.
 * This makes `npm run test:e2e` seamless - no manual build step required.
 */

import { execSync } from 'node:child_process'
import { existsSync } from 'node:fs'
import path from 'node:path'

const ROOT_DIR = path.resolve(__dirname, '..')

export default async function globalSetup(): Promise<void> {
  console.log('\n🔧 E2E Global Setup: Ensuring builds are ready...\n')

  // 1. Build Rust backend if needed
  const rustBinaryPath = path.join(ROOT_DIR, 'rust-backend/target/debug/rust-backend')
  if (!existsSync(rustBinaryPath)) {
    console.log('📦 Building Rust backend...')
    execSync('cargo build', {
      cwd: path.join(ROOT_DIR, 'rust-backend'),
      stdio: 'inherit',
    })
    console.log('✅ Rust backend built\n')
  } else {
    console.log('✅ Rust backend already built\n')
  }

  // 2. Build Electron app (always rebuild to ensure fresh)
  console.log('📦 Building Electron app via electron-vite...')
  execSync('npx electron-vite build', {
    cwd: ROOT_DIR,
    stdio: 'inherit',
  })
  console.log('✅ Electron app built\n')

  console.log('🚀 Ready to run E2E tests!\n')
}
