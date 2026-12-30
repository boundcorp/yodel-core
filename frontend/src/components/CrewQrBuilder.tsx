import QRCode from 'qrcode';
import { useMemo, useState } from 'react';

function base64UrlEncodeUtf8(str: string): string {
  const bytes = new TextEncoder().encode(str);
  let binary = '';
  for (const b of bytes) binary += String.fromCharCode(b);
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

const DEFAULT_WAKE_PACK: Array<[string, string, string, number, number]> = [
  ['Hey Main', 'hey main', 'SPEAK_IN_ROOM', 101, 1],
  ['Over', 'over', 'END_TX', 0, 1],
  ['Cancel', 'cancel', 'CANCEL_TX', 0, 1],
  ['Mute Yodel', 'mute yodel', 'SET_MUTE', 0, 1],
];

const BASE32_ALPHABET = 'abcdefghjkmnpqrstuvwxyz23456789';

function generateCsprngPassphrase(): string {
  // 26 base32 chars from crypto.getRandomValues() -> 26 * 5 = 130 bits of cryptographic entropy
  const bytes = new Uint8Array(26);
  crypto.getRandomValues(bytes);
  let out = '';
  for (let i = 0; i < bytes.length; i++) {
    out += BASE32_ALPHABET[bytes[i] & 31];
    if (i === 5 || i === 12 || i === 19) out += '-';
  }
  return out;
}

export function CrewQrBuilder() {
  const [passphrase, setPassphrase] = useState('open-mesh');
  const [profile, setProfile] = useState<'SF7' | 'SF10'>('SF7');
  const [kbps, setKbps] = useState<6 | 8 | 12>(8);
  const [roomsCsv, setRoomsCsv] = useState('#MAIN, #SQUAD, #CAMP, #LONG-RANGE');
  const [includeWake, setIncludeWake] = useState(true);
  const [meshtasticTextOnly, setMeshtasticTextOnly] = useState(true);
  const [serverName, setServerName] = useState('');
  const [serverUrl, setServerUrl] = useState('');
  const [serverPublic, setServerPublic] = useState(false);
  const [copied, setCopied] = useState(false);

  const randomizeKey = () => {
    setPassphrase(generateCsprngPassphrase());
    setCopied(false);
  };

  const isWeakPass = passphrase.trim().length < 12 || passphrase.trim().toLowerCase() === 'open-mesh';

  const { uri, jsonPretty, modules } = useMemo(() => {
    const cleanPass = passphrase.trim() || 'open-mesh';
    const rawRooms = roomsCsv
      .split(',')
      .map((s) => s.trim().toUpperCase().replace(/[^A-Z0-9#_-]/g, ''))
      .filter(Boolean)
      .slice(0, 6);
    const rooms: Array<[number, string]> = (rawRooms.length > 0 ? rawRooms : ['#MAIN']).map(
      (name, i) => [101 + i, name.startsWith('#') ? name : `#${name}`],
    );

    const cleanSrvUrl = serverUrl.trim();
    const cleanSrvName = serverName.trim();
    const bundle: Record<string, unknown> = {
      v: 1,
      pass: cleanPass,
      prof: profile,
      kbps,
      mtxt: meshtasticTextOnly,
      ...(cleanSrvUrl
        ? {
            srvName: cleanSrvName || 'Yodel Base',
            srvUrl: cleanSrvUrl,
            srvPub: serverPublic ? 1 : 0,
          }
        : {}),
      rooms,
      wake: includeWake ? DEFAULT_WAKE_PACK : [],
    };
    const compact = JSON.stringify(bundle);
    const nextUri = `yodel://crew/v1?p=${base64UrlEncodeUtf8(compact)}`;

    let qrData: { size: number; rects: Array<{ x: number; y: number; w: number }> } | null = null;
    try {
      const qr = QRCode.create(nextUri, { errorCorrectionLevel: 'M' });
      const size = qr.modules.size;
      const rects: Array<{ x: number; y: number; w: number }> = [];
      for (let r = 0; r < size; r++) {
        let start = -1;
        for (let c = 0; c <= size; c++) {
          const dark = c < size && qr.modules.get(r, c) === 1;
          if (dark && start < 0) start = c;
          else if (!dark && start >= 0) {
            rects.push({ x: start, y: r, w: c - start });
            start = -1;
          }
        }
      }
      qrData = { size, rects };
    } catch {
      qrData = null;
    }

    return {
      uri: nextUri,
      jsonPretty: JSON.stringify(bundle, null, 2),
      modules: qrData,
    };
  }, [passphrase, profile, kbps, roomsCsv, includeWake, meshtasticTextOnly, serverName, serverUrl, serverPublic]);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(uri);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      // Clipboard unavailable in non-HTTPS preview
    }
  };

  return (
    <section className="rounded-2xl border border-[var(--yodel-repaired)]/50 bg-[var(--yodel-surface)] p-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <div className="text-[11px] font-black tracking-widest text-[var(--yodel-repaired)] uppercase">
            100% Client-Side · Zero Server Storage
          </div>
          <h2 className="mt-1 text-lg font-extrabold">
            Interactive Offline Crew QR Generator
          </h2>
          <p className="mt-1 text-xs leading-relaxed text-[var(--yodel-text-secondary)]">
            Generate a real, scannable{' '}
            <code className="rounded bg-[var(--yodel-panel)] px-1.5 py-0.5 font-mono text-[0.9em] text-[var(--yodel-text)]">
              yodel://crew/v1
            </code>{' '}
            QR code right in your browser. Point any iOS or Android camera with Yodel installed to import
            the shared AES-256-GCM crew key, channels, RF profile, and wake rules instantly.
          </p>
        </div>
        <button
          type="button"
          onClick={randomizeKey}
          className="rounded-lg border border-[var(--yodel-beacon)]/50 bg-[var(--yodel-beacon)]/10 px-3 py-1.5 font-mono text-[11px] font-black text-[var(--yodel-beacon)] transition hover:bg-[var(--yodel-beacon)]/20"
        >
          GENERATE 130-BIT KEY ↻
        </button>
      </div>

      <div className="mt-5 grid gap-6 md:grid-cols-[1.25fr_auto]">
        {/* Form Controls */}
        <div className="min-w-0 space-y-4">
          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label className="block text-[11px] font-bold text-[var(--yodel-text-secondary)] uppercase">
                Crew Passphrase (AES-256-GCM)
              </label>
              <input
                type="text"
                value={passphrase}
                onChange={(e) => setPassphrase(e.target.value)}
                className="mt-1.5 w-full rounded-xl border border-[var(--yodel-border)] bg-[var(--yodel-bg)] px-3 py-2 font-mono text-xs text-[var(--yodel-text)] focus:border-[var(--yodel-beacon)] focus:outline-none"
                placeholder="open-mesh"
              />
              <div
                className={`mt-1 font-mono text-[10px] font-bold ${
                  isWeakPass ? 'text-[var(--yodel-beacon)]' : 'text-[var(--yodel-live)]'
                }`}
              >
                {isWeakPass
                  ? 'Demo key — click GENERATE 130-BIT KEY for private crews'
                  : 'CSPRNG high-entropy crew key'}
              </div>
            </div>

            <div>
              <label className="block text-[11px] font-bold text-[var(--yodel-text-secondary)] uppercase">
                Channels (Comma-Separated)
              </label>
              <input
                type="text"
                value={roomsCsv}
                onChange={(e) => setRoomsCsv(e.target.value)}
                className="mt-1.5 w-full rounded-xl border border-[var(--yodel-border)] bg-[var(--yodel-bg)] px-3 py-2 font-mono text-xs text-[var(--yodel-text)] focus:border-[var(--yodel-beacon)] focus:outline-none"
                placeholder="#MAIN, #SQUAD, #CAMP"
              />
            </div>
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <div className="text-[11px] font-bold text-[var(--yodel-text-secondary)] uppercase">
                RF Profile
              </div>
              <div className="mt-1.5 flex gap-2">
                {(
                  [
                    { id: 'SF7', label: 'SF7 · 500 kHz' },
                    { id: 'SF10', label: 'SF10 · 250 kHz' },
                  ] as const
                ).map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => {
                      setProfile(opt.id);
                      setKbps(opt.id === 'SF10' ? 6 : 8);
                    }}
                    className={`flex-1 rounded-xl border px-3 py-2 font-mono text-xs font-extrabold transition ${
                      profile === opt.id
                        ? 'border-[var(--yodel-beacon)] bg-[var(--yodel-beacon)]/15 text-[var(--yodel-beacon)]'
                        : 'border-[var(--yodel-border)] bg-[var(--yodel-bg)] text-[var(--yodel-text-secondary)]'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>

            <div>
              <div className="text-[11px] font-bold text-[var(--yodel-text-secondary)] uppercase">
                libopus Bitrate
              </div>
              <div className="mt-1.5 flex gap-2">
                {([6, 8, 12] as const).map((rate) => (
                  <button
                    key={rate}
                    type="button"
                    onClick={() => setKbps(rate)}
                    className={`flex-1 rounded-xl border py-2 font-mono text-xs font-extrabold transition ${
                      kbps === rate
                        ? 'border-[var(--yodel-repaired)] bg-[var(--yodel-repaired)]/15 text-[var(--yodel-repaired)]'
                        : 'border-[var(--yodel-border)] bg-[var(--yodel-bg)] text-[var(--yodel-text-secondary)]'
                    }`}
                  >
                    {rate}k
                  </button>
                ))}
              </div>
            </div>
          </div>

          <label className="flex cursor-pointer items-center gap-2.5 text-xs font-semibold text-[var(--yodel-text-secondary)]">
            <input
              type="checkbox"
              checked={includeWake}
              onChange={(e) => setIncludeWake(e.target.checked)}
              className="h-4 w-4 accent-[var(--yodel-beacon)]"
            />
            Include starter zero-shot wake rules (Hey Main, Over, Cancel, Mute Yodel)
          </label>

          <label className="flex cursor-pointer items-center gap-2.5 text-xs font-semibold text-[var(--yodel-text-secondary)]">
            <input
              type="checkbox"
              checked={meshtasticTextOnly}
              onChange={(e) => setMeshtasticTextOnly(e.target.checked)}
              className="h-4 w-4 accent-[var(--yodel-repaired)]"
            />
            Meshtastic Text-Only opt-in (captions, GPS &amp; pins only on public Meshtastic repeaters)
          </label>

          {/* Optional Self-Hosted Yodel Base Server Uplink */}
          <div className="space-y-2 rounded-xl border border-[var(--yodel-border)] bg-[var(--yodel-bg)]/70 p-3">
            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <label className="block text-[10px] font-bold text-[var(--yodel-text-secondary)] uppercase">
                  Optional Yodel Base URL (wss://)
                </label>
                <input
                  type="text"
                  value={serverUrl}
                  onChange={(e) => setServerUrl(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-[var(--yodel-border)] bg-[var(--yodel-surface)] px-2.5 py-1.5 font-mono text-xs text-[var(--yodel-text)] focus:border-[var(--yodel-repaired)] focus:outline-none"
                  placeholder="wss://base.example.com/ws (optional)"
                />
              </div>
              <div>
                <label className="block text-[10px] font-bold text-[var(--yodel-text-secondary)] uppercase">
                  Crew / Server Name &amp; Visibility
                </label>
                <div className="mt-1 flex items-center gap-2">
                  <input
                    type="text"
                    value={serverName}
                    onChange={(e) => setServerName(e.target.value)}
                    className="min-w-0 flex-1 rounded-lg border border-[var(--yodel-border)] bg-[var(--yodel-surface)] px-2.5 py-1.5 font-mono text-xs text-[var(--yodel-text)] focus:border-[var(--yodel-repaired)] focus:outline-none"
                    placeholder="Yodel Base"
                  />
                  <button
                    type="button"
                    onClick={() => setServerPublic((v) => !v)}
                    className={`shrink-0 rounded-lg border px-2 py-1.5 font-mono text-[10px] font-extrabold ${
                      serverPublic
                        ? 'border-[var(--yodel-live)] bg-[var(--yodel-live)]/15 text-[var(--yodel-live)]'
                        : 'border-[var(--yodel-border)] bg-[var(--yodel-surface)] text-[var(--yodel-text-secondary)]'
                    }`}
                  >
                    {serverPublic ? 'PUBLIC' : 'PRIVATE'}
                  </button>
                </div>
              </div>
            </div>
            <p className="text-[11px] leading-relaxed text-[var(--yodel-text-secondary)]">
              Leave blank for strict off-grid LoRa, or peer with 1–2 Yodel Base Servers (configure
              a 2nd failover server in mobile Settings). Air-gapped{' '}
              <code className="rounded bg-[var(--yodel-panel)] px-1 py-0.5 font-mono text-[10px]">
                LOCAL_ACCOUNTS
              </code>{' '}
              servers also issue one-time{' '}
              <code className="rounded bg-[var(--yodel-panel)] px-1 py-0.5 font-mono text-[10px]">
                yodel://enroll/v2
              </code>{' '}
              QRs from their Web Console.
            </p>
          </div>

          {/* Encoded URI + Copy */}
          <div className="rounded-xl border border-[var(--yodel-border)] bg-[var(--yodel-bg)] p-3">
            <div className="flex items-center justify-between gap-2">
              <span className="font-mono text-[10px] font-bold text-[var(--yodel-text-secondary)] uppercase">
                Deep Link URI ({uri.length} chars)
              </span>
              <button
                type="button"
                onClick={handleCopy}
                className="font-mono text-[10px] font-black text-[var(--yodel-live)] hover:underline"
              >
                {copied ? 'COPIED ✓' : 'COPY URI'}
              </button>
            </div>
            <div className="mt-1.5 break-all font-mono text-[11px] text-[var(--yodel-repaired)]">
              {uri}
            </div>
          </div>

          <details className="rounded-xl border border-[var(--yodel-border)] bg-[var(--yodel-bg)] px-3 py-2 text-xs">
            <summary className="cursor-pointer font-mono text-[11px] font-bold text-[var(--yodel-text-secondary)]">
              Inspect Decoded JSON Payload
            </summary>
            <pre className="mt-2 overflow-x-auto font-mono text-[11px] text-[var(--yodel-live)]">
              {jsonPretty}
            </pre>
          </details>
        </div>

        {/* Scannable High-Contrast SVG QR Preview */}
        <div className="flex flex-col items-center justify-center rounded-2xl border border-[var(--yodel-border)] bg-[var(--yodel-bg)] p-5">
          <div className="rounded-xl bg-white p-3 shadow-sm">
            {modules ? (
              <svg
                width={184}
                height={184}
                viewBox={`0 0 ${modules.size} ${modules.size}`}
                shapeRendering="crispEdges"
                aria-label="Scannable Yodel Crew Sync QR Code"
              >
                <rect width={modules.size} height={modules.size} fill="#FFFFFF" />
                {modules.rects.map((r, i) => (
                  <rect key={i} x={r.x} y={r.y} width={r.w} height={1} fill="#0B1016" />
                ))}
              </svg>
            ) : (
              <div className="flex h-[184px] w-[184px] items-center justify-center font-mono text-xs text-[#0B1016]">
                QR Error
              </div>
            )}
          </div>
          <div className="mt-3 text-center font-mono text-[10px] font-bold text-[var(--yodel-text-secondary)]">
            SCAN WITH iOS OR ANDROID CAMERA
          </div>
          <div className="mt-0.5 font-mono text-[10px] text-[var(--yodel-beacon)]">
            {profile} · {kbps} kbps · AES-256-GCM
          </div>
        </div>
      </div>
    </section>
  );
}
