#!/bin/sh
set -eu

echo "Initializing KALAM database..."

python - <<'PY'
from speech_service.database import connect, initialize

with connect() as db:
    initialize(db)

print("Database initialized successfully.")
PY

echo "Starting KALAM..."

exec python -m uvicorn speech_service.server:app \
    --host 0.0.0.0 \
    --port 8143
