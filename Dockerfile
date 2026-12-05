FROM node:24-bookworm-slim AS console
WORKDIR /build
ENV NEXT_TELEMETRY_DISABLED=1
COPY frontend/package.json frontend/package-lock.json ./
RUN npm ci
COPY frontend/ ./
RUN npm run build

FROM python:3.14-slim

WORKDIR /app
ENV PYTHONDONTWRITEBYTECODE=1 PYTHONUNBUFFERED=1
COPY requirements.txt ./
RUN python -m pip install --no-cache-dir --only-binary=:all: --require-hashes -r requirements.txt
COPY intelpark/ ./intelpark/
COPY --from=console /build/out/ ./intelpark/web/console/
USER 10001:10001
EXPOSE 8080
CMD ["python", "-m", "intelpark", "serve", "--host", "0.0.0.0"]
