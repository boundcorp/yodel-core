FROM python:3.12-slim

RUN apt-get update && apt-get install -y --no-install-recommends \
    libopus0 \
    && rm -rf /var/lib/apt/lists/*

RUN pip install --no-cache-dir \
    django \
    "psycopg[binary]" \
    "uvicorn[standard]" \
    aiohttp \
    cryptography \
    numpy \
    pyserial \
    pyyaml \
    whitenoise \
    faster-whisper

WORKDIR /app
COPY yodel_base.py /app/yodel_base.py
COPY asgi.py /app/asgi.py
COPY manage.py /app/manage.py
COPY yodel-base.example.toml /app/yodel-base.example.toml
COPY yodel_django /app/yodel_django
COPY bots /app/bots
COPY templates /app/templates
COPY static /app/static

RUN mkdir -p /tmp/build-data && YODEL_DATA_DIR=/tmp/build-data python manage.py collectstatic --noinput && rm -rf /tmp/build-data

ENV YODEL_HOST=0.0.0.0
ENV YODEL_PORT=8787
ENV YODEL_DATA_DIR=/data
ENV YODEL_STT_MODEL=small.en
ENV YODEL_STT_CACHE=/data/stt-models
EXPOSE 8787

CMD ["uvicorn", "asgi:application", "--host", "0.0.0.0", "--port", "8787", "--proxy-headers", "--forwarded-allow-ips=*"]
