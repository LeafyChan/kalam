FROM node:24-bookworm-slim AS frontend

WORKDIR /app

COPY engine/package.json engine/package-lock.json ./engine/

RUN npm --prefix engine ci

COPY engine/ ./engine/

RUN npm --prefix engine run build \
    && npm --prefix engine run build:web

FROM python:3.12-slim-bookworm

WORKDIR /app

ENV PYTHONUNBUFFERED=1 \
    PYTHONDONTWRITEBYTECODE=1 \
    DEVICE=cpu \
    COMPUTE=int8 \
    KALAM_STT=local \
    KALAM_MODEL=/app/models/whisper-base.en

RUN apt-get update \
    && apt-get install -y --no-install-recommends \
       libsndfile1 libgomp1 ca-certificates \
    && rm -rf /var/lib/apt/lists/*

COPY requirements.txt .

RUN pip install --no-cache-dir -r requirements.txt

RUN python -c "from faster_whisper.utils import download_model; download_model('base.en', output_dir='/app/models/whisper-base.en')"

COPY speech_service/ ./speech_service/
COPY web/ ./web/

COPY --from=frontend /app/web/build/ ./web/build/
COPY --from=frontend /app/web/engine.js ./web/engine.js

COPY scripts/docker-entrypoint.sh ./docker-entrypoint.sh

RUN chmod +x docker-entrypoint.sh

EXPOSE 8143

CMD ["./docker-entrypoint.sh"]
