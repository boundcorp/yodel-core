# Yodel — 2-Week Autonomous Hourly Grind Architecture

**Goal:** Enable an agent to run **hourly self-managed development, visual UX testing, and iteration** on `boundcorp/yodel` for up to 2 weeks without drifting, breaking builds, spamming noise, or losing context across turns.

---

## 1. Why a Naive Hourly Cron Fails (and How We Prevent It)

A naive "run every hour and keep building" loop breaks in 4 predictable ways:
1. **Context Amnesia / Duplicate Work:** Each tick forgets what failed or what was already tried.
   - **Fix:** Maintain a single durable **`GRIND_STATE.md`** (queue, current milestone, test metrics, known regressions, visual critique log) committed in the repo.
2. **Silent Visual / UX Regressions:** Code compiles, unit tests pass, but buttons clip, overflow, or look cluttered on mobile.
   - **Fix:** Every UI tick **must** run an automated headless **Android Emulator UX Capture + Vision Critique** loop (boot/check `MeditatePixel`, run deterministic interaction script, capture screenshots of all screens, visually inspect every PNG with multimodal vision, and fail the tick if layout/contrast/hierarchy degrades!).
3. **Infinite Polish / Scope Creep:** Agent invents random features instead of finishing high-leverage user value.
   - **Fix:** Strict **prioritized milestone queue** in `docs/VISION_AND_ROADMAP.md` + `GRIND_STATE.md` with explicit "Done Criteria" per item, alternating between **Feature Ticks**, **UX Polish / Penpot-Alignment Ticks**, and **Soak / Regression Hardening Ticks**.
4. **Runaway Compute / Dirty Tree / Unreviewed Breakage:**
   - **Fix:** Every tick works cleanly against `main` (or feature branches + self-review checklist), requires `npx tsc --noEmit` + `./gradlew :yodel-radio:testDebugUnitTest :app:assembleDebug` + `pio run -e t1000e -e t1000e_relay` + emulator smoke pass **before** committing/pushing, and auto-reverts if verification fails.

---

## 2. Recommended Hourly Loop Blueprint (Per Tick = ~8–15 Min Active Work)

```text
[Hourly Trigger]
      │
      ▼
1. ORIENT (read-only, ~30s)
   - Read GRIND_STATE.md + docs/VISION_AND_ROADMAP.md + git log -5
   - Sync any new visual specs/feedback from Penpot design thread (2a7cad2c)
   - Check emulator (MeditatePixel) & Metro health; auto-recover if dead
      │
      ▼
2. SELECT EXACTLY ONE SCOPED SLICE (from prioritized queue)
   - Feature slice | UX/Glare polish slice | 2-peer soak test | Firmware/Pebble slice
      │
      ▼
3. IMPLEMENT + UNIT TESTS
   - Write clean code + JUnit/TS tests for the slice
      │
      ▼
4. VERIFY (Automated Gate — ALL must pass)
   - `npx tsc --noEmit`
   - `./gradlew :yodel-radio:testDebugUnitTest :app:assembleDebug`
   - `pio run -e t1000e -e t1000e_relay` (if firmware touched)
   - Install APK on headless `MeditatePixel` emulator
   - Run automated UI tour script (`scripts/ux_tour.py`):
       * Home (Dark & Daylight Glare) + TEST YODEL + ARQ 25% loss + Captions
       * Wake Words + Training Wizard
       * Crew QR Sync + Deep-link round-trip
       * Radio & Crew Hub + Custom Room + Persistence across force-stop
   - Visually inspect captured screenshots via multimodal `read_file`
      │
      ▼
5. CRITIQUE & RECORD
   - Log visual/UX findings into `GRIND_STATE.md` (turning real defects into next tick's P0)
   - Commit + push verified code & updated walkthrough screenshots
   - Emit a crisp 5-line delta summary (and ONLY escalate to Lee on true human blockers)
```

---

## 3. Guardrails & Human-Attention Bubbling (`NEEDS_LEE.md`)

- **Dedicated Human Decision Inbox (`NEEDS_LEE.md`):**
  - Never bury open questions, hardware blockers, or product tradeoffs inside long status logs.
  - Whenever an hourly tick discovers a genuine decision, ambiguity, UX tradeoff, or external/hardware gate, add a crisp numbered multiple-choice entry (e.g. `Q7-A (Recommended)` / `Q7-B`) to **`NEEDS_LEE.md`** and continue working on non-blocked queue items using safe defaults.
  - Whenever Lee answers an item, apply the choice immediately and move it to `## ✅ Resolved Decisions` so it is never re-asked.
  - Every periodic digest opens with a **`Needs Lee (N)`** summary block at the very top—if `N == 0`, state `No human blockers` in one line.
- **Time-Bounded Windows:** Run in structured windows (e.g., **24h / 24 hourly ticks** or **48h / 48 ticks**, rolling cleanly via `schedule` or Ergonaut watch) with a daily digest for Lee rather than an unbounded runaway loop.
- **Background Task Hygiene:** Never leave the Android emulator or Metro bundler burning CPU/RAM between hourly ticks. Start them on demand during Step 4 (Verify) and cleanly stop both before ending the tick so only the lightweight hourly schedule remains active while idle.
- **Zero Unapproved Spend / External Side Effects:** No paid API calls, no Play Store / App Store submissions, no external messaging, no unlocking Rigel's physical display.
- **Design-to-Code Sync:** Pull approved screens & tokens from the Penpot design thread (`2a7cad2c`) directly into Yodel's theme/components rather than inventing diverging designs.
- **Automated Regression Suite (`scripts/ux_tour.py`):** Build a deterministic Python/ADB/Android-CLI UX test harness right inside `boundcorp/yodel/scripts/` so every hourly tick tests *every* screen end-to-end (including force-stop persistence and simulated 2-rider packet loss) and flags regressions automatically.
- **Hardware Gate Awareness:** Clearly separate **emulator-verifiable work** (UI, ARQ, audio DSP, wake words, persistence, 2-peer mock, `.uf2`/`.pbw` compilation, iOS scaffolding) from **physical-hardware-blocked work** (live T1000-E RF range test, real helmet mic wind test) so the loop never wastes ticks pretending to verify RF without hardware.
