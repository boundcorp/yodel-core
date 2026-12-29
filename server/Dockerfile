FROM python:3.12-slim

RUN apt-get update && apt-get install -y --no-install-recommends \
    libopus0 \
    && rm -rf /var/lib/apt/lists/*

RUN pip install --no-cache-dir aiohttp cryptography numpy faster-whisper

WORKDIR /app
COPY yodel_base.py /app/yodel_base.py
COPY static /app/static

ENV YODEL_HOST=0.0.0.0
ENV YODEL_PORT=8787
ENV YODEL_STT_MODEL=small.en
ENV YODEL_STT_CACHE=/data/stt-models
EXPOSE 8787

CMD ["python3", "/app/yodel_base.py"]
