# Yodel Base — Self-Hosted Crew Server (`server/`)

Self-hosted home/ridge crew server and interactive browser Walkie-Talkie Console.

## Quick Start (Docker + Optional Cloudflare Tunnel)

1. Copy the environment template:
   ```bash
   cp .env.example .env
   chmod 600 .env
   ```
2. Run locally on `http://localhost:8787`:
   ```bash
   docker compose up -d --build
   ```
3. Or expose over HTTPS/WSS via Cloudflare Tunnel (set `CLOUDFLARE_TUNNEL_TOKEN` in `.env`, which is gitignored):
   ```bash
   docker compose --profile tunnel up -d --build
   ```

## Architecture Roadmap

- **Phase 1 (Live Now):** Zero-knowledge `wss://` 5G/Wi-Fi binary packet broker (`/ws?topic=<crewTopicHex>`), interactive browser Walkie-Talkie Console (`/` with real 60 ms 8 kbps `libopus` + AES-256-GCM Yodel v2 audio, captions, pins, and WebP photos), plus planned USB-CDC Serial T1000-E gateway driver (`YRX`/`YTX`), Swarm NACK repair cache, and self-hosted **LiveKit** WebRTC sidecar.
- **Phase 2:** Pluggable Crew AI bots — configurable rooms per server, pluggable LLM endpoint, configurable wake phrase, last-`X`-messages context window, and tunable auto-summarization.

See [../docs/yodel-base-and-bench.md](../docs/yodel-base-and-bench.md) for the full architecture and serial bridge spec.
