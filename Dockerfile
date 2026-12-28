# Multi-stage single-service Docker build for Render (and cloud container hosts)
# Serves the built Vite React SPA + FastAPI REST API + WebSockets on 0.0.0.0:$PORT

# Stage 1: Build React + Vite frontend
FROM node:22-alpine AS web-builder
WORKDIR /web
COPY apps/web/package.json apps/web/package-lock.json* ./
RUN npm install --no-audit --no-fund
COPY apps/web/ .
RUN npm run build

# Stage 2: Python FastAPI runtime serving API + built SPA
FROM python:3.11-slim AS runtime
WORKDIR /app

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    NETSPECTRE_ENV=production \
    NETSPECTRE_SERVE_STATIC_DIR=/app/static \
    PORT=8083

COPY services/api/requirements.txt ./
RUN pip install --no-cache-dir -r requirements.txt

COPY services/api/app ./app
COPY services/api/tests ./tests
COPY --from=web-builder /web/dist ./static

RUN useradd -r -u 10001 -m netspectre && chown -R netspectre:netspectre /app
USER netspectre

EXPOSE 8083

CMD ["sh", "-c", "exec uvicorn app.main:app --host 0.0.0.0 --port ${PORT:-8083} --workers 1"]
