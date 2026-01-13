const { spawn } = require('child_process');
const chokidar = require('chokidar');
const path = require('path');
const fs = require('fs');

const RUST_BINARY = path.join(__dirname, '../rust-backend/target/debug/rust-backend');
let electronProcess = null;
let cargoWatchProcess = null;
let binaryWatcher = null;

function spawnCargoWatch() {
  console.log('\n🦀 Starting cargo-watch for Rust backend...');

  cargoWatchProcess = spawn('cargo', ['watch', '-x', 'build', '-C', 'rust-backend'], {
    stdio: 'inherit',
    shell: true
  });

  cargoWatchProcess.on('exit', (code) => {
    console.log(`\ncargo-watch exited with code ${code}`);
  });
}

function spawnElectron() {
  if (electronProcess) {
    console.log('\n🔄 Restarting Electron...');
    electronProcess.kill('SIGTERM');
  }

  console.log('\n🚀 Starting Electron with Vite HMR...');
  electronProcess = spawn('npx', ['electron-vite', 'dev'], {
    stdio: 'inherit',
    shell: true,
    env: { ...process.env, NODE_ENV: 'development' }
  });

  electronProcess.on('exit', (code) => {
    console.log(`\nElectron exited with code ${code}`);
    electronProcess = null;
  });
}

function watchBinary() {
  console.log('\n👀 Watching for Rust backend binary changes...');

  // Wait for initial build
  const waitForBinary = () => {
    if (fs.existsSync(RUST_BINARY)) {
      console.log('✅ Rust backend binary found');
      setupBinaryWatcher();
      spawnElectron();
    } else {
      console.log('⏳ Waiting for Rust backend binary...');
      setTimeout(waitForBinary, 1000);
    }
  };

  waitForBinary();
}

function setupBinaryWatcher() {
  if (binaryWatcher) {
    binaryWatcher.close();
  }

  binaryWatcher = chokidar.watch(RUST_BINARY, {
    persistent: true,
    ignoreInitial: true
  });

  binaryWatcher.on('change', () => {
    console.log('\n✨ Rust backend binary updated');
    spawnElectron();
  });

  binaryWatcher.on('error', (error) => {
    console.error('Watcher error:', error);
  });
}

// Cleanup on exit
function cleanup() {
  console.log('\n\n👋 Shutting down development environment...');
  if (electronProcess) electronProcess.kill();
  if (cargoWatchProcess) cargoWatchProcess.kill();
  if (binaryWatcher) binaryWatcher.close();
  process.exit(0);
}

process.on('SIGINT', cleanup);
process.on('SIGTERM', cleanup);

// Main execution
console.log('🎯 TerraEdit Development Environment');
console.log('='.repeat(50));

spawnCargoWatch();
watchBinary();
