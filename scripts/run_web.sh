#!/usr/bin/env bash
# Nueva interfaz del Portafolio (FastAPI + React). Compila el frontend si cambió y levanta la API
# en el puerto 8502, accesible desde el celular en la misma red (http://<ip-de-la-mac>:8502).
# Streamlit sigue aparte en el 8501.
set -euo pipefail
cd "$(dirname "$0")/.."
PORT="${PORT:-8502}"
if [ ! -d web/node_modules ]; then (cd web && npm ci); fi
if [ ! -f web/dist/index.html ] || [ -n "$(find web/src web/index.html -newer web/dist/index.html -print -quit)" ]; then
  (cd web && npm run build)
fi
exec ./venv/bin/python -m uvicorn api.main:app --host 0.0.0.0 --port "$PORT"
