#!/bin/bash
# Create a test project for E2E tests

# Start backend in background
cd "$(dirname "$0")/rust-backend"
cargo run > /tmp/terraedit-backend.log 2>&1 &
BACKEND_PID=$!

# Wait for backend to start
echo "Waiting for backend to start..."
for i in {1..30}; do
  if curl -s http://localhost:3000/api/projects > /dev/null 2>&1; then
    echo "Backend is ready!"
    break
  fi
  sleep 1
done

# Create test project
echo "Creating test project..."
curl -X POST http://localhost:3000/api/projects/create \
  -H "Content-Type: application/json" \
  -d '{"name": "Test Project E2E", "dtm_path": "/Users/amber/Code/terrain-editor-tauri-old/electron-app/fixtures/test-dtm.tif"}' \
  2>&1

# Kill backend
echo "Stopping backend..."
kill $BACKEND_PID 2>/dev/null
wait $BACKEND_PID 2>/dev/null

echo "Done! Test project created."
