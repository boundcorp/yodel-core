import { CrewGpsProtocolDemo } from '../components/CrewGpsProtocolDemo';
import { DocsSubNav } from '../components/DocsSubNav';
import { LoraAirtimeCalculator } from '../components/LoraAirtimeCalculator';

export function ProtocolPage() {
  return (
    <div className="space-y-10">
      <DocsSubNav />
      <header className="space-y-3">
        <div className="text-xs font-black tracking-widest text-[var(--yodel-repaired)] uppercase">
          Yodel Wire Specification · Version 2 / 3 (Ed25519 Signed)
        </div>
        <h1 className="text-3xl font-black tracking-tight md:text-4xl">
          Unified Yodel-ARQ Protocol
        </h1>
        <p className="max-w-3xl text-sm leading-relaxed text-[var(--yodel-text-secondary)] md:text-base">
          Yodel removes the traditional split between live walkie-talkie PTT and async voice notes.
          Every utterance streams live in 60 ms Opus frames, and receivers repair any dropped
          packets via selective-repeat bitmask NACKs into a verified, replayable clip.
        </p>
      </header>

      {/* RF Profiles */}
      <section className="rounded-2xl border border-[var(--yodel-border)] bg-[var(--yodel-surface)] p-6">
        <h2 className="text-lg font-extrabold">1. US915 LoRa Profiles</h2>
        <div className="mt-4 overflow-x-auto">
          <table className="w-full min-w-[640px] text-left text-sm">
            <thead className="border-b border-[var(--yodel-border)] text-xs text-[var(--yodel-text-secondary)] uppercase">
              <tr>
                <th className="py-2 pr-4">Profile</th>
                <th className="py-2 pr-4">Freq</th>
                <th className="py-2 pr-4">SF / BW / CR</th>
                <th className="py-2 pr-4">TX Power</th>
                <th className="py-2">Default Audio</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--yodel-border)]/60 font-mono text-xs">
              <tr>
                <td className="py-3 pr-4 font-bold text-[var(--yodel-beacon)]">LIVE_SF7_BW500</td>
                <td className="py-3 pr-4">915.0 MHz</td>
                <td className="py-3 pr-4">SF7 · 500 kHz · 4/5 (8 sym)</td>
                <td className="py-3 pr-4">+22 dBm</td>
                <td className="py-3">libopus 8 kbps (60 ms, In-Band FEC) · 500 ms SF10 CAD peek</td>
              </tr>
              <tr>
                <td className="py-3 pr-4 font-bold text-[var(--yodel-repaired)]">DEEP_SF10_BW250</td>
                <td className="py-3 pr-4">915.0 MHz</td>
                <td className="py-3 pr-4">SF10 · 250 kHz · 4/5 (8 or 150 sym CAD)</td>
                <td className="py-3 pr-4">+22 dBm</td>
                <td className="py-3">libopus 6 kbps + signed captions / GPS / pins (YTX10)</td>
              </tr>
            </tbody>
          </table>
        </div>
      </section>

      {/* Interactive Airtime & Hop Calculator */}
      <LoraAirtimeCalculator />

      {/* Binary Frame */}
      <section className="rounded-2xl border border-[var(--yodel-border)] bg-[var(--yodel-surface)] p-6">
        <h2 className="text-lg font-extrabold">2. Binary Frame Layout (≤ 220 bytes)</h2>
        <pre className="mt-4 overflow-x-auto rounded-xl border border-[var(--yodel-border)] bg-[var(--yodel-bg)] p-4 font-mono text-xs leading-relaxed text-[var(--yodel-repaired)]">
{`+-----------------------------------------------------------------------------+
| 12-byte Header (unencrypted, authenticated as AES-256-GCM AAD)              |
|  [0]     ver (4b=2) | type (4b: 1..10, see packet catalog below)            |
|  [1..2]  roomId (uint16 BE)                                                 |
|  [3..4]  senderId (uint16 BE)     <-- unique per device, zero nonce reuse   |
|  [5..6]  clipId (uint16 BE)                                                 |
|  [7]     hopCount (4b) | maxHops (4b)   <-- hopCount masked out of AAD      |
|  [8..11] nonceSalt (int32 BE)     <-- persisted monotonic counter           |
+-----------------------------------------------------------------------------+
| AES-256-GCM Ciphertext + 12-byte (96-bit) Auth Tag                          |
| (Control/end packets append 64B Ed25519 deviceSignature; 0B on CLIP_FRAME)  |
+-----------------------------------------------------------------------------+`}
        </pre>

        <div className="mt-5 grid gap-3 md:grid-cols-2">
          {[
            ['1 · CLIP_FRAME', '[1B codecId][2B frameIndex][1B flags (bit0=isRepair, bit1=hasTarget)][opt 2B targetSenderId][opusBytes]', 'Played live immediately (with In-Band FEC/PLC). Helper swarm repairs seal under the helper’s own senderId + targetSenderId (zero key/nonce spoofing).'],
            ['2 · CLIP_END', '[1B codecId][2B totalFrames][2B durationMs] + opt [16B framesDigest16][64B Ed25519 sig]', 'Transmitted 2× (40 ms apart) on PTT release (~109 B signed) to verify all frame hashes and trigger immediate gap repair.'],
            ['3 · CLIP_NACK', '[2B targetSenderId][2B baseFrameIndex][4B missingBitmask]', 'Jittered 32-bit selective-repeat bitmask fulfilled by sender, caching peers, or Yodel Base Swarm NACK Cache.'],
            ['4 · BEACON', '[1B bat][1B nameLen][callsign] + opt [flags: 0x01 GPS | 0x02 Cert | 0x04 Inv | 0x08 Idle][GPS][134B DeviceCert][4B invHash]', 'Presence heartbeat with opt-in AES-256-GCM GPS (~1.1 cm), 3-state LIVE/IDLE presence flag (0x08), netsplit inventory hash, and root-signed Ed25519 DeviceCert for 3-tier trust & spoof guard.'],
            ['5 · CLIP_TRANSCRIPT', '[1B textLen <= 160][UTF-8 caption] + opt [64B Ed25519 sig]', 'Transmitted 2× (40 ms apart, ~149 B signed) after CLIP_END for searchable Voice Feed captions, Pebble wrist HUD & lock-screen alerts.'],
            ['6 · LOCATION_PIN', '[4B latE7][4B lonE7][2B altM][1B labelLen <= 32][UTF-8 label] + opt [64B Ed25519 sig]', 'Signed encrypted rally pin broadcast 2× across rooms for instant plotting on the offline Crew Map & radar.'],
            ['7 · MEDIA_CHUNK', '[1B fmt|flags][2B chunkIdx][opt 2B targetSenderId][chunkBytes]', 'Dual-tier progressive images (WebP/AVIF/JPEG): <= 5 KB on SF7 (<= 2 KB SF10), <= 512 KB HD over IP uplink; strictly yields to live PTT.'],
            ['8 · MEDIA_END', '[1B fmt|tier][2B chunks][4B totalBytes][2B W][2B H][4B CRC32][caption] + opt [64B sig]', 'Transmitted 2× to verify IEEE CRC-32 integrity and upgrade existing LoRa preview thumbnails to HD in-place.'],
            ['9 · SYNC_INVENTORY', '[1B pageIdx][1B count <= 25][count × (2B senderId, 2B msgId, 1B kind)]', 'Rolling 50-msg / 6h netsplit catch-up manifest exchanged when peer BEACON inventoryHash diverges.'],
            ['10 · SYNC_REQUEST', '[2B targetSenderId][1B count <= 24][count × (2B senderId, 2B msgId, 1B kind)]', 'Polite catch-up request: full auto-backfill over IP uplink; lightweight captions & pins only over LoRa until user taps SYNC.'],
          ].map(([name, layout, desc]) => (
            <div
              key={name}
              className="rounded-xl border border-[var(--yodel-border)] bg-[var(--yodel-bg)] p-4"
            >
              <div className="font-mono text-xs font-black text-[var(--yodel-beacon)]">{name}</div>
              <div className="mt-1 font-mono text-[11px] text-[var(--yodel-text)]">{layout}</div>
              <p className="mt-2 text-xs text-[var(--yodel-text-secondary)]">{desc}</p>
            </div>
          ))}
        </div>
      </section>

      {/* Interactive Crew GPS & Rally Pin Protocol Explorer */}
      <CrewGpsProtocolDemo />

      {/* Crew QR + BLE GATT */}
      <section className="grid gap-5 md:grid-cols-2">
        <div className="min-w-0 rounded-2xl border border-[var(--yodel-border)] bg-[var(--yodel-surface)] p-6">
          <h2 className="text-lg font-extrabold">
            3. Offline Crew QR Sync (
            <code className="rounded bg-[var(--yodel-panel)] px-1.5 py-0.5 font-mono text-sm">
              yodel://crew/v1
            </code>
            )
          </h2>
          <p className="mt-2 text-xs leading-relaxed text-[var(--yodel-text-secondary)]">
            Zero-server offline pairing with explicit confirmation modals before any local config
            changes. Crews support <code className="rounded bg-[var(--yodel-panel)] px-1 py-0.5 font-mono text-[11px]">0–2</code>{' '}
            peered Yodel Base Servers (primary + failover), plus air-gapped{' '}
            <code className="rounded bg-[var(--yodel-panel)] px-1 py-0.5 font-mono text-[11px]">
              yodel://enroll/v2
            </code>{' '}
            device enrollment QR links for private <code className="rounded bg-[var(--yodel-panel)] px-1 py-0.5 font-mono text-[11px]">LOCAL_ACCOUNTS</code> servers:
          </p>
          <pre className="mt-3 overflow-x-auto rounded-xl border border-[var(--yodel-border)] bg-[var(--yodel-bg)] p-3 font-mono text-[11px] text-[var(--yodel-live)]">
{`yodel://crew/v1?p=<base64url({
  "v": 1,
  "pass": "<130-bit CSPRNG key>",
  "prof": "SF7",
  "kbps": 8,
  "mtxt": true,
  "srvName": "Yodel Base",
  "srvUrl": "wss://base.example.com/ws",
  "rooms": [[101, "#MAIN"], [102, "#SQUAD"]],
  "wake": [["Hey Main", "hey main", "SPEAK_IN_ROOM", 101, 1]]
})>`}
          </pre>
        </div>

        <div className="rounded-2xl border border-[var(--yodel-border)] bg-[var(--yodel-surface)] p-6">
          <h2 className="text-lg font-extrabold">4. BLE Transports (Native RF + Meshtastic Bridge)</h2>
          <ul className="mt-3 space-y-2 font-mono text-xs text-[var(--yodel-text-secondary)]">
            <li>
              <strong className="text-[var(--yodel-text)]">Native Yodel RF:</strong>{' '}
              796f6465-6c00-4a10-8000-000000000001 (CONFIG · PACKET · BUTTON)
            </li>
            <li>
              <strong className="text-[var(--yodel-text)]">Stock Meshtastic Bridge:</strong>{' '}
              6ba1b218-15a8-461f-9fa8-5dcae273eafd (ToRadio / FromRadio / FromNum, PortNum.PRIVATE_APP = 256 + &quot;YD&quot; prefix)
            </li>
            <li>
              <strong className="text-[var(--yodel-text)]">Polite Town Mesh:</strong> 650 ms
              pacing on LongFast (instant captions + async audio), 45 ms on ShortFast / ShortTurbo
            </li>
          </ul>
        </div>
      </section>

      {/* Measured DSP & Codec Benchmarks */}
      <section className="rounded-2xl border border-[var(--yodel-border)] bg-[var(--yodel-surface)] p-6">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h2 className="text-lg font-extrabold">
            5. Verified Native DSP &amp; Codec Benchmarks
          </h2>
          <span className="font-mono text-xs text-[var(--yodel-live)]">
            scripts/run_dsp_bench.sh · ALL PASS
          </span>
        </div>
        <p className="mt-2 text-xs leading-relaxed text-[var(--yodel-text-secondary)]">
          Measured directly against the vendored C/C++ production pipeline: 120 Hz 2nd-order
          Butterworth HPF (<code className="rounded bg-[var(--yodel-panel)] px-1.5 py-0.5 font-mono text-[11px] text-[var(--yodel-text)]">yodel_hpf.h</code>) → Xiph RNNoise 0.1.1 → libopus 1.5.2 (48 kHz mono, 60 ms
          frames, VoIP + In-Band FEC + DTX) under synthetic 25–35 mph turbulent wind gusts.
        </p>
        <div className="mt-4 overflow-x-auto">
          <table className="w-full min-w-[640px] text-left text-sm">
            <thead className="border-b border-[var(--yodel-border)] text-xs text-[var(--yodel-text-secondary)] uppercase">
              <tr>
                <th className="py-2 pr-4">Scenario / Profile</th>
                <th className="py-2 pr-4">Mean Frame</th>
                <th className="py-2 pr-4">Peak Frame</th>
                <th className="py-2 pr-4">Wind Cut / VAD</th>
                <th className="py-2">Pipeline Latency</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--yodel-border)]/60 font-mono text-xs">
              <tr>
                <td className="py-3 pr-4 font-bold text-[var(--yodel-live)]">Pure Turbulent Wind (25–35 mph)</td>
                <td className="py-3 pr-4">DTX suppressed</td>
                <td className="py-3 pr-4">—</td>
                <td className="py-3 pr-4 text-[var(--yodel-live)]">-27.68 dB · VAD 0.15</td>
                <td className="py-3">&lt; 1.0 ms / 60 ms fr</td>
              </tr>
              <tr>
                <td className="py-3 pr-4 font-bold text-[var(--yodel-repaired)]">6 kbps (SF10 / 250 kHz)</td>
                <td className="py-3 pr-4">43.2 B (≤ 50 B)</td>
                <td className="py-3 pr-4">51 B</td>
                <td className="py-3 pr-4">FEC 2/2 · PLC 1/1</td>
                <td className="py-3">1.30 ms / 60 ms fr</td>
              </tr>
              <tr>
                <td className="py-3 pr-4 font-bold text-[var(--yodel-beacon)]">8 kbps (SF7 / 500 kHz)</td>
                <td className="py-3 pr-4">58.9 B (≤ 68 B)</td>
                <td className="py-3 pr-4">68 B</td>
                <td className="py-3 pr-4">FEC 2/2 · PLC 1/1</td>
                <td className="py-3">1.29 ms / 60 ms fr (46× RT)</td>
              </tr>
              <tr>
                <td className="py-3 pr-4 font-bold text-[var(--yodel-text)]">12 kbps (Hi-Fi Voice)</td>
                <td className="py-3 pr-4">87.8 B (≤ 100 B)</td>
                <td className="py-3 pr-4">108 B</td>
                <td className="py-3 pr-4">FEC 2/2 · PLC 1/1</td>
                <td className="py-3">1.43 ms / 60 ms fr</td>
              </tr>
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
