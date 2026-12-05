# Forge Local Development Guide

## Prerequisites
- Node.js 22+
- Python 3.11+
- Docker Desktop (for local MongoDB replica set & SeaweedFS S3)

## Quick Start
```bash
cp .env.example .env
docker compose up -d
```

### TypeScript Business API
```bash
cd apps/api
npm install
npm run typecheck
npm test
npm run dev
```

### Python AI Service
```bash
cd apps/ai
python -m venv .venv
.venv/Scripts/activate   # or source .venv/bin/activate on Linux/macOS
pip install -e ".[dev]"
pytest -v
uvicorn app.main:app --reload --port 8000
```
