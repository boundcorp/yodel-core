import React, { useMemo, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import Svg, { Circle, Line, Polygon, Rect, Text as SvgText } from 'react-native-svg';

import { useYodelTheme } from '@/design/ThemeContext';
import { RADII, riderAccentColor } from '@/design/tokens';
import type { CrewPin, GpsFix, PeerRider } from '../../../modules/yodel-radio';

const RANGE_STEPS_M = [150, 300, 500, 1000, 2000, 5000, 10000, 25000];
const CARDINALS = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];
const PIN_PRESETS = ['Rally', 'Staging', 'Hazard', 'Regroup'];

interface ProjectedPoint {
  dxM: number;
  dyM: number;
  distM: number;
  bearingDeg: number;
  cardinal: string;
}

function projectRelative(
  anchorLat: number,
  anchorLon: number,
  targetLat: number,
  targetLon: number,
): ProjectedPoint {
  const metersPerDegLat = 111_320;
  const metersPerDegLon = Math.max(1_000, 111_320 * Math.cos((anchorLat * Math.PI) / 180));
  const dyM = (targetLat - anchorLat) * metersPerDegLat;
  const dxM = (targetLon - anchorLon) * metersPerDegLon;
  const distM = Math.hypot(dxM, dyM);
  const bearingDeg = ((Math.atan2(dxM, dyM) * 180) / Math.PI + 360) % 360;
  const cardinal = CARDINALS[Math.round(bearingDeg / 45) % 8];
  return { dxM, dyM, distM, bearingDeg, cardinal };
}

function formatDistance(meters: number): string {
  if (meters < 1000) return `${Math.round(meters)}m`;
  if (meters < 10000) return `${(meters / 1000).toFixed(2)}km`;
  return `${(meters / 1000).toFixed(1)}km`;
}

function formatRingLabel(meters: number): string {
  if (meters < 1000) return `${Math.round(meters)}m`;
  return `${(meters / 1000).toFixed(meters % 1000 === 0 ? 0 : 1)}km`;
}

function formatElevDelta(deltaM: number | null): string | null {
  if (deltaM === null) return null;
  if (Math.abs(deltaM) < 2) return '±0m';
  return `${deltaM > 0 ? '+' : ''}${Math.round(deltaM)}m`;
}

export interface CrewMapWidgetProps {
  selfCallsign: string;
  selfLocation: GpsFix | null;
  shareLocation: boolean;
  peers: PeerRider[];
  pins: CrewPin[];
  compact?: boolean;
  onToggleShareLocation: (enabled: boolean) => void;
  onDropPin: (label: string) => void;
  onClearPins?: () => void;
  onAuditionPeer?: (senderId: number) => void;
}

export function CrewMapWidget({
  selfCallsign,
  selfLocation,
  shareLocation,
  peers,
  pins,
  compact = false,
  onToggleShareLocation,
  onDropPin,
  onClearPins,
  onAuditionPeer,
}: CrewMapWidgetProps) {
  const { theme } = useYodelTheme();
  const [selectedKey, setSelectedKey] = useState<string | null>(null);
  const [pinComposerOpen, setPinComposerOpen] = useState(false);
  const [customPinLabel, setCustomPinLabel] = useState('');

  const gpsPeers = useMemo(
    () => peers.filter((p) => typeof p.lat === 'number' && typeof p.lon === 'number'),
    [peers],
  );

  // Anchor map at selfLocation when available, else centroid of crew GPS / pins
  const anchor = useMemo(() => {
    if (selfLocation) {
      return { lat: selfLocation.lat, lon: selfLocation.lon, altM: selfLocation.altM, isSelf: true };
    }
    const pts: Array<{ lat: number; lon: number; altM: number }> = [];
    for (const p of gpsPeers) {
      if (p.lat != null && p.lon != null) pts.push({ lat: p.lat, lon: p.lon, altM: p.altM ?? 0 });
    }
    for (const pin of pins) {
      pts.push({ lat: pin.lat, lon: pin.lon, altM: pin.altM });
    }
    if (pts.length === 0) return null;
    const lat = pts.reduce((a, b) => a + b.lat, 0) / pts.length;
    const lon = pts.reduce((a, b) => a + b.lon, 0) / pts.length;
    const altM = Math.round(pts.reduce((a, b) => a + b.altM, 0) / pts.length);
    return { lat, lon, altM, isSelf: false };
  }, [selfLocation, gpsPeers, pins]);

  const projectedPeers = useMemo(() => {
    if (!anchor) return [];
    return gpsPeers.map((peer) => {
      const proj = projectRelative(anchor.lat, anchor.lon, peer.lat!, peer.lon!);
      const elevDelta =
        anchor.isSelf && peer.altM != null ? peer.altM - anchor.altM : null;
      return { peer, proj, elevDelta, key: `peer-${peer.senderId}` };
    });
  }, [anchor, gpsPeers]);

  const projectedPins = useMemo(() => {
    if (!anchor) return [];
    return pins.map((pin) => {
      const proj = projectRelative(anchor.lat, anchor.lon, pin.lat, pin.lon);
      const elevDelta = anchor.isSelf ? pin.altM - anchor.altM : null;
      return { pin, proj, elevDelta, key: `pin-${pin.id}` };
    });
  }, [anchor, pins]);

  const rangeM = useMemo(() => {
    let maxDist = 0;
    for (const p of projectedPeers) maxDist = Math.max(maxDist, p.proj.distM);
    for (const p of projectedPins) maxDist = Math.max(maxDist, p.proj.distM);
    const needed = Math.max(250, maxDist * 1.25);
    return RANGE_STEPS_M.find((step) => step >= needed) ?? RANGE_STEPS_M[RANGE_STEPS_M.length - 1];
  }, [projectedPeers, projectedPins]);

  const svgW = 320;
  const svgH = compact ? 176 : 210;
  const cx = svgW / 2;
  const cy = svgH / 2 + 2;
  const maxR = Math.min(cx - 28, cy - 18);

  const toCanvas = (dxM: number, dyM: number) => {
    const scale = maxR / rangeM;
    let px = dxM * scale;
    let py = -dyM * scale;
    const r = Math.hypot(px, py);
    if (r > maxR) {
      px = (px / r) * maxR;
      py = (py / r) * maxR;
    }
    return { x: cx + px, y: cy + py };
  };

  const selectedPeer = projectedPeers.find((item) => item.key === selectedKey) ?? null;
  const selectedPin = projectedPins.find((item) => item.key === selectedKey) ?? null;

  const handleDropNamedPin = (rawLabel: string) => {
    const clean = rawLabel.trim().slice(0, 32) || 'Rally Pin';
    onDropPin(clean);
    setCustomPinLabel('');
    setPinComposerOpen(false);
  };

  return (
    <View style={[styles.card, { backgroundColor: theme.surface, borderColor: theme.border }]}>
      {/* Header Row */}
      <View style={styles.headerRow}>
        <View style={styles.titleWrap}>
          <Text style={[styles.title, { color: theme.text }]}>CREW MAP</Text>
          <View
            style={[
              styles.countBadge,
              {
                backgroundColor: gpsPeers.length > 0 ? theme.liveTint : theme.bg,
                borderColor: gpsPeers.length > 0 ? theme.liveMint : theme.border,
              },
            ]}
          >
            <Text
              style={[
                styles.countBadgeText,
                { color: gpsPeers.length > 0 ? theme.liveMint : theme.textMuted },
              ]}
            >
              {gpsPeers.length} GPS · {pins.length} PIN{pins.length === 1 ? '' : 'S'}
            </Text>
          </View>
        </View>

        <View style={styles.headerActions}>
          <Pressable
            accessibilityLabel="Toggle GPS Sharing"
            style={[
              styles.pillBtn,
              {
                backgroundColor: shareLocation ? theme.repairedTint : theme.bg,
                borderColor: shareLocation ? theme.repairedCyan : theme.border,
              },
            ]}
            onPress={() => onToggleShareLocation(!shareLocation)}
          >
            <Text
              style={[
                styles.pillBtnText,
                { color: shareLocation ? theme.repairedCyan : theme.textMuted },
              ]}
            >
              {shareLocation ? 'GPS TX ON' : 'GPS OFF'}
            </Text>
          </Pressable>

          <Pressable
            accessibilityLabel="Drop Rally Pin"
            style={[
              styles.pillBtn,
              {
                backgroundColor: pinComposerOpen ? theme.beacon : theme.beaconTint,
                borderColor: theme.beacon,
              },
            ]}
            onPress={() => setPinComposerOpen((v) => !v)}
          >
            <Text
              style={[
                styles.pillBtnText,
                { color: pinComposerOpen ? theme.beaconText : theme.beacon },
              ]}
            >
              {pinComposerOpen ? '✕ CANCEL' : '◆ DROP PIN'}
            </Text>
          </Pressable>
        </View>
      </View>

      {/* Named Rally Pin Presets & Custom Label Composer */}
      {pinComposerOpen ? (
        <View style={[styles.pinComposer, { backgroundColor: theme.bg, borderColor: theme.beacon }]}>
          <View style={styles.presetRow}>
            {PIN_PRESETS.map((preset) => (
              <Pressable
                key={preset}
                accessibilityLabel={`Drop pin ${preset}`}
                style={[
                  styles.presetChip,
                  { backgroundColor: theme.beaconTint, borderColor: theme.beacon },
                ]}
                onPress={() => handleDropNamedPin(preset)}
              >
                <Text style={[styles.presetChipText, { color: theme.beacon }]}>◆ {preset}</Text>
              </Pressable>
            ))}
          </View>
          <View style={styles.customPinRow}>
            <TextInput
              style={[
                styles.customPinInput,
                { backgroundColor: theme.surface, color: theme.text, borderColor: theme.border },
              ]}
              value={customPinLabel}
              onChangeText={setCustomPinLabel}
              maxLength={32}
              placeholder="Custom pin label (e.g. North Lot)…"
              placeholderTextColor={theme.textMuted}
              returnKeyType="send"
              onSubmitEditing={() => handleDropNamedPin(customPinLabel)}
            />
            <Pressable
              style={[styles.sendPinBtn, { backgroundColor: theme.beacon }]}
              onPress={() => handleDropNamedPin(customPinLabel)}
            >
              <Text style={[styles.sendPinText, { color: theme.beaconText }]}>SEND</Text>
            </Pressable>
          </View>
        </View>
      ) : null}

      {/* Offline Tactical SVG Radar / Coordinate Plot */}
      <View style={[styles.canvasWrap, { backgroundColor: theme.bg, borderColor: theme.border }]}>
        <Svg width="100%" height={svgH} viewBox={`0 0 ${svgW} ${svgH}`}>
          <Rect x={0} y={0} width={svgW} height={svgH} rx={10} fill={theme.bg} />

          {/* Concentric Range Rings */}
          {[0.5, 1.0].map((frac, idx) => (
            <Circle
              key={idx}
              cx={cx}
              cy={cy}
              r={maxR * frac}
              fill="none"
              stroke={theme.border}
              strokeWidth={idx === 1 ? 1.2 : 0.9}
              strokeDasharray={idx === 1 ? undefined : '4 4'}
            />
          ))}

          {/* Crosshair Axes */}
          <Line
            x1={cx}
            y1={cy - maxR - 4}
            x2={cx}
            y2={cy + maxR + 4}
            stroke={theme.border}
            strokeWidth={0.9}
            strokeDasharray="3 4"
          />
          <Line
            x1={cx - maxR - 4}
            y1={cy}
            x2={cx + maxR + 4}
            y2={cy}
            stroke={theme.border}
            strokeWidth={0.9}
            strokeDasharray="3 4"
          />

          {/* North-Up Compass Labels */}
          <SvgText
            x={cx}
            y={cy - maxR - 6}
            fill={theme.beacon}
            fontSize={9}
            fontWeight="900"
            textAnchor="middle"
          >
            N
          </SvgText>
          <SvgText
            x={cx}
            y={cy + maxR + 12}
            fill={theme.textMuted}
            fontSize={8}
            fontWeight="700"
            textAnchor="middle"
          >
            S
          </SvgText>
          <SvgText
            x={cx + maxR + 10}
            y={cy + 3}
            fill={theme.textMuted}
            fontSize={8}
            fontWeight="700"
            textAnchor="middle"
          >
            E
          </SvgText>
          <SvgText
            x={cx - maxR - 10}
            y={cy + 3}
            fill={theme.textMuted}
            fontSize={8}
            fontWeight="700"
            textAnchor="middle"
          >
            W
          </SvgText>

          {/* Range Scale Labels (single template strings to avoid RN-SVG multi-TSpan overlap) */}
          <SvgText
            x={cx + maxR * 0.5 + 3}
            y={cy - 4}
            fill={theme.textMuted}
            fontSize={8}
            fontWeight="700"
          >
            {`${formatRingLabel(rangeM * 0.5)}`}
          </SvgText>
          <SvgText
            x={svgW - 10}
            y={15}
            fill={theme.repairedCyan}
            fontSize={8.5}
            fontWeight="800"
            textAnchor="end"
          >
            {`RANGE ${formatRingLabel(rangeM)}`}
          </SvgText>

          {/* Bearing Line to Selected Target */}
          {selectedPeer ? (
            (() => {
              const pt = toCanvas(selectedPeer.proj.dxM, selectedPeer.proj.dyM);
              return (
                <Line
                  x1={cx}
                  y1={cy}
                  x2={pt.x}
                  y2={pt.y}
                  stroke={riderAccentColor(selectedPeer.peer.senderId)}
                  strokeWidth={1.5}
                  strokeDasharray="4 3"
                />
              );
            })()
          ) : null}
          {selectedPin ? (
            (() => {
              const pt = toCanvas(selectedPin.proj.dxM, selectedPin.proj.dyM);
              return (
                <Line
                  x1={cx}
                  y1={cy}
                  x2={pt.x}
                  y2={pt.y}
                  stroke={theme.beacon}
                  strokeWidth={1.5}
                  strokeDasharray="4 3"
                />
              );
            })()
          ) : null}

          {/* Self Position Center Marker */}
          {anchor?.isSelf ? (
            <>
              <Circle cx={cx} cy={cy} r={10} fill={`${theme.repairedCyan}26`} />
              <Circle
                cx={cx}
                cy={cy}
                r={4.5}
                fill={theme.repairedCyan}
                stroke={theme.bg}
                strokeWidth={1.5}
              />
              <SvgText
                x={cx}
                y={cy + 16}
                fill={theme.repairedCyan}
                fontSize={8}
                fontWeight="800"
                textAnchor="middle"
              >
                {selfCallsign.slice(0, 8)}
              </SvgText>
            </>
          ) : (
            <Circle
              cx={cx}
              cy={cy}
              r={4}
              fill="none"
              stroke={theme.textMuted}
              strokeWidth={1.2}
              strokeDasharray="2 2"
            />
          )}

          {/* Encrypted Rally Pins (Beacon Orange Diamonds) */}
          {projectedPins.map(({ pin, proj, key }, idx) => {
            const pt = toCanvas(proj.dxM, proj.dyM);
            const isSel = selectedKey === key;
            const s = isSel ? 6.5 : 5;
            const diamond = `${pt.x},${pt.y - s} ${pt.x + s},${pt.y} ${pt.x},${pt.y + s} ${pt.x - s},${pt.y}`;
            // Place pin label to the left or below when near center to prevent peer-label collision
            const nearCenter = proj.distM < rangeM * 0.12;
            const labelX = nearCenter ? pt.x - 10 : pt.x + 8;
            const labelY = nearCenter ? pt.y - 6 - idx * 8 : pt.y + 3;
            const anchorAlign = nearCenter ? 'end' : 'start';
            return (
              <React.Fragment key={key}>
                <Polygon
                  points={diamond}
                  fill={theme.beacon}
                  stroke={theme.bg}
                  strokeWidth={1.2}
                />
                <SvgText
                  x={labelX}
                  y={labelY}
                  fill={theme.beacon}
                  fontSize={8}
                  fontWeight="800"
                  textAnchor={anchorAlign}
                >
                  {`${pin.label.slice(0, 12)}`}
                </SvgText>
              </React.Fragment>
            );
          })}

          {/* Crew Peer Markers */}
          {projectedPeers.map(({ peer, proj, key }) => {
            const pt = toCanvas(proj.dxM, proj.dyM);
            const color = riderAccentColor(peer.senderId);
            const isSel = selectedKey === key;
            return (
              <React.Fragment key={key}>
                {isSel ? (
                  <Circle cx={pt.x} cy={pt.y} r={11} fill={`${color}33`} />
                ) : null}
                <Circle
                  cx={pt.x}
                  cy={pt.y}
                  r={isSel ? 6 : 5}
                  fill={color}
                  stroke={theme.bg}
                  strokeWidth={1.5}
                />
                <SvgText
                  x={pt.x}
                  y={pt.y - 9}
                  fill={theme.text}
                  fontSize={9}
                  fontWeight="900"
                  textAnchor="middle"
                >
                  {`${peer.callsign.slice(0, 10)}`}
                </SvgText>
              </React.Fragment>
            );
          })}
        </Svg>

        {/* Bottom-left coordinate readout */}
        <View style={styles.coordBar}>
          <Text style={[styles.coordText, { color: theme.textMuted }]}>
            {selfLocation
              ? `SELF ${selfLocation.lat.toFixed(4)}, ${selfLocation.lon.toFixed(4)} · ${selfLocation.altM}m`
              : 'OFFLINE RADAR · WAITING FOR PHONE GPS FIX'}
          </Text>
          {pins.length > 0 && onClearPins ? (
            <Pressable onPress={onClearPins}>
              <Text style={[styles.clearText, { color: theme.txRed }]}>CLEAR PINS</Text>
            </Pressable>
          ) : null}
        </View>
      </View>

      {/* Interactive Crew & Rally Pin Selector Strips (separate rows so 2+ peers never hide pins) */}
      {projectedPeers.length > 0 || projectedPins.length > 0 ? (
        <View style={styles.chipStack}>
          {projectedPeers.length > 0 ? (
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={styles.chipRow}
              style={styles.chipScroll}
            >
              {projectedPeers.map(({ peer, proj, elevDelta, key }) => {
                const accent = riderAccentColor(peer.senderId);
                const active = selectedKey === key;
                const elev = formatElevDelta(elevDelta);
                return (
                  <Pressable
                    key={key}
                    style={[
                      styles.targetChip,
                      {
                        backgroundColor: active ? `${accent}24` : theme.bg,
                        borderColor: active ? accent : theme.border,
                      },
                    ]}
                    onPress={() => setSelectedKey(active ? null : key)}
                  >
                    <View style={[styles.dot, { backgroundColor: accent }]} />
                    <Text style={[styles.targetChipText, { color: theme.text }]}>
                      {peer.callsign} · {formatDistance(proj.distM)} {proj.cardinal}
                      {elev ? ` · ${elev}` : ''}
                    </Text>
                  </Pressable>
                );
              })}
            </ScrollView>
          ) : null}

          {projectedPins.length > 0 ? (
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={styles.chipRow}
              style={styles.chipScroll}
            >
              {projectedPins.map(({ pin, proj, key }) => {
                const active = selectedKey === key;
                return (
                  <Pressable
                    key={key}
                    style={[
                      styles.targetChip,
                      {
                        backgroundColor: active ? theme.beaconTint : theme.bg,
                        borderColor: active ? theme.beacon : theme.border,
                      },
                    ]}
                    onPress={() => setSelectedKey(active ? null : key)}
                  >
                    <Text style={[styles.pinGlyph, { color: theme.beacon }]}>◆</Text>
                    <Text style={[styles.targetChipText, { color: theme.text }]}>
                      {pin.label} · {formatDistance(proj.distM)} {proj.cardinal}
                    </Text>
                  </Pressable>
                );
              })}
            </ScrollView>
          ) : null}
        </View>
      ) : (
        <Text style={[styles.emptyHint, { color: theme.textMuted }]}>
          Encrypted GPS coordinates ride inside BEACON packets (AES-256-GCM) — zero cell service or map tiles required.
        </Text>
      )}

      {/* Selected Peer or Pin Inspector */}
      {selectedPeer ? (
        <View
          style={[
            styles.inspector,
            { backgroundColor: theme.bg, borderColor: riderAccentColor(selectedPeer.peer.senderId) },
          ]}
        >
          <View style={{ flex: 1 }}>
            <Text style={[styles.inspectorTitle, { color: theme.text }]}>
              {selectedPeer.peer.callsign} · {formatDistance(selectedPeer.proj.distM)}{' '}
              {selectedPeer.proj.cardinal} ({Math.round(selectedPeer.proj.bearingDeg)}°)
            </Text>
            <Text style={[styles.inspectorSub, { color: theme.textSecondary }]}>
              {selectedPeer.peer.lat?.toFixed(4)}, {selectedPeer.peer.lon?.toFixed(4)}
              {selectedPeer.peer.altM != null ? ` · ${selectedPeer.peer.altM}m` : ''}
              {selectedPeer.elevDelta != null ? ` (${formatElevDelta(selectedPeer.elevDelta)})` : ''} ·{' '}
              {selectedPeer.peer.rssiDbm} dBm
            </Text>
          </View>
          {onAuditionPeer ? (
            <Pressable
              style={[
                styles.chimeBtn,
                { backgroundColor: theme.repairedTint, borderColor: theme.repairedCyan },
              ]}
              onPress={() => onAuditionPeer(selectedPeer.peer.senderId)}
            >
              <Text style={[styles.chimeBtnText, { color: theme.repairedCyan }]}>
                ♪ {selectedPeer.peer.chimeName}
              </Text>
            </Pressable>
          ) : null}
        </View>
      ) : selectedPin ? (
        <View style={[styles.inspector, { backgroundColor: theme.bg, borderColor: theme.beacon }]}>
          <View style={{ flex: 1 }}>
            <Text style={[styles.inspectorTitle, { color: theme.beacon }]}>
              ◆ {selectedPin.pin.label} · {formatDistance(selectedPin.proj.distM)}{' '}
              {selectedPin.proj.cardinal} ({Math.round(selectedPin.proj.bearingDeg)}°)
            </Text>
            <Text style={[styles.inspectorSub, { color: theme.textSecondary }]}>
              By {selectedPin.pin.senderCallsign} · {selectedPin.pin.lat.toFixed(4)},{' '}
              {selectedPin.pin.lon.toFixed(4)} · {selectedPin.pin.altM}m
            </Text>
          </View>
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    borderRadius: RADII.lg,
    padding: 12,
    borderWidth: 1,
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 6,
    marginBottom: 8,
  },
  titleWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  title: {
    fontSize: 12,
    fontWeight: '900',
    letterSpacing: 1.1,
  },
  countBadge: {
    borderWidth: 1,
    borderRadius: 6,
    paddingHorizontal: 6,
    paddingVertical: 2,
  },
  countBadgeText: {
    fontSize: 9,
    fontWeight: '800',
    fontFamily: 'monospace',
  },
  headerActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  pillBtn: {
    borderWidth: 1,
    borderRadius: 7,
    paddingHorizontal: 8,
    paddingVertical: 4,
  },
  pillBtnText: {
    fontSize: 9.5,
    fontWeight: '900',
    letterSpacing: 0.4,
  },
  pinComposer: {
    borderWidth: 1,
    borderRadius: RADII.md,
    padding: 8,
    marginBottom: 8,
    gap: 7,
  },
  presetRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
  },
  presetChip: {
    borderWidth: 1,
    borderRadius: 7,
    paddingHorizontal: 8,
    paddingVertical: 5,
  },
  presetChipText: {
    fontSize: 10,
    fontWeight: '900',
  },
  customPinRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  customPinInput: {
    flex: 1,
    borderWidth: 1,
    borderRadius: 8,
    paddingHorizontal: 10,
    paddingVertical: 6,
    fontSize: 11.5,
  },
  sendPinBtn: {
    borderRadius: 8,
    paddingHorizontal: 12,
    paddingVertical: 7,
  },
  sendPinText: {
    fontSize: 10.5,
    fontWeight: '900',
  },
  canvasWrap: {
    borderWidth: 1,
    borderRadius: RADII.md,
    overflow: 'hidden',
  },
  coordBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 10,
    paddingBottom: 6,
  },
  coordText: {
    fontSize: 9.5,
    fontWeight: '700',
    fontFamily: 'monospace',
  },
  clearText: {
    fontSize: 9,
    fontWeight: '900',
    letterSpacing: 0.5,
  },
  chipStack: {
    marginTop: 7,
    gap: 5,
  },
  chipScroll: {
    flexGrow: 0,
  },
  chipRow: {
    gap: 6,
    alignItems: 'center',
  },
  targetChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    borderWidth: 1,
    borderRadius: 8,
    paddingHorizontal: 7,
    paddingVertical: 4,
  },
  dot: {
    width: 7,
    height: 7,
    borderRadius: 3.5,
  },
  pinGlyph: {
    fontSize: 10,
    fontWeight: '900',
  },
  targetChipText: {
    fontSize: 10,
    fontWeight: '800',
    fontFamily: 'monospace',
  },
  emptyHint: {
    fontSize: 10.5,
    lineHeight: 15,
    marginTop: 8,
  },
  inspector: {
    marginTop: 8,
    borderWidth: 1,
    borderRadius: RADII.sm,
    paddingHorizontal: 10,
    paddingVertical: 8,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  inspectorTitle: {
    fontSize: 11.5,
    fontWeight: '800',
  },
  inspectorSub: {
    fontSize: 10,
    fontFamily: 'monospace',
    marginTop: 2,
  },
  chimeBtn: {
    borderWidth: 1,
    borderRadius: 7,
    paddingHorizontal: 8,
    paddingVertical: 5,
  },
  chimeBtnText: {
    fontSize: 10,
    fontWeight: '800',
  },
});
