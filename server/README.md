# Yodel Base — Self-Hosted Crew Server (`server/`)

Self-hosted home/ridge crew server (generated from `cookiecutter-django-boundcorp`) planned in two phases:

- **Phase 1:** Zero-knowledge `wss://` 5G/Wi-Fi packet broker (enabling real-time phone-to-phone chat over cellular/Wi-Fi before/alongside LoRa), USB-CDC Serial T1000-E gateway driver (`YRX`/`YTX`), Swarm NACK repair cache, local crew map/archive UI, and self-hosted **LiveKit** WebRTC sidecar (listen-only spectators by default, `can_tx_lora` RBAC, PTT-gated + bridge VAD).
- **Phase 2:** **`django-ergo`** bots framework — configurable rooms per server, pluggable LLM endpoint, configurable wake phrase, last-`X`-messages context window, and tunable auto-summarization.

See [../docs/yodel-base-and-bench.md](../docs/yodel-base-and-bench.md) for the full architecture and serial bridge spec.
