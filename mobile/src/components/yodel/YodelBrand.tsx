import React from 'react';
import { Text, View } from 'react-native';
import Svg, { Path, Rect } from 'react-native-svg';

import { useYodelTheme } from '@/design/ThemeContext';

export type BrandVariant = 'primary' | 'daylight' | 'mono';

/**
 * Yodel Beacon Brandmark — Geometric triangle peak with negative-space `Y` + radiating LoRa arcs.
 */
export function YodelBeaconMark({
  size = 40,
  variant,
}: {
  size?: number;
  variant?: BrandVariant;
}) {
  const { mode } = useYodelTheme();
  const resolved: BrandVariant = variant ?? (mode === 'daylight' ? 'daylight' : 'primary');

  const bgFill =
    resolved === 'mono' ? '#FFFFFF' : resolved === 'daylight' ? '#C23B06' : '#FF6A2B';
  const fgFill = resolved === 'daylight' ? '#F4F7FA' : '#0B1016';

  return (
    <Svg width={size} height={size} viewBox="0 0 128 128" fill="none">
      <Rect x={4} y={4} width={120} height={120} rx={28} fill={bgFill} />
      <Path
        d="M41 44C47.5 36.8 55.3 33 64 33C72.7 33 80.5 36.8 87 44"
        stroke={fgFill}
        strokeWidth={7.5}
        strokeLinecap="round"
      />
      <Path
        d="M51 54.5C54.8 50.2 59.2 48 64 48C68.8 48 73.2 50.2 77 54.5"
        stroke={fgFill}
        strokeWidth={7.5}
        strokeLinecap="round"
      />
      <Path d="M64 60L77.5 76.5L64 89L50.5 76.5L64 60Z" fill={fgFill} />
      <Path d="M46 82L59.5 94.5V106H25L46 82Z" fill={fgFill} />
      <Path d="M82 82L103 106H68.5V94.5L82 82Z" fill={fgFill} />
    </Svg>
  );
}

/**
 * Geometric pure-vector `YODEL` wordmark (never breaks across font packs).
 */
export function YodelWordmark({
  height = 24,
  color,
}: {
  height?: number;
  color?: string;
}) {
  const { theme } = useYodelTheme();
  const fill = color ?? theme.text;
  const width = Math.round(height * (280 / 64));

  return (
    <Svg width={width} height={height} viewBox="0 0 280 64" fill="none">
      <Path d="M8 10H21.5L32 29.5L42.5 10H56L38 41V56H26V41L8 10Z" fill={fill} />
      <Path
        fillRule="evenodd"
        clipRule="evenodd"
        d="M84 9C69.5 9 59 19 59 33C59 47 69.5 57 84 57C98.5 57 109 47 109 33C109 19 98.5 9 84 9ZM84 20C76.2 20 71 25.5 71 33C71 40.5 76.2 46 84 46C91.8 46 97 40.5 97 33C97 25.5 91.8 20 84 20Z"
        fill={fill}
      />
      <Path
        fillRule="evenodd"
        clipRule="evenodd"
        d="M121 10H141C156 10 166 19.2 166 33C166 46.8 156 56 141 56H121V10ZM133 21V45H140.5C148.8 45 154 40.2 154 33C154 25.8 148.8 21 140.5 21H133Z"
        fill={fill}
      />
      <Path d="M178 10H217V21H190V27.5H213V38H190V45H218V56H178V10Z" fill={fill} />
      <Path d="M230 10H242V45H271V56H230V10Z" fill={fill} />
    </Svg>
  );
}

/**
 * Horizontal Logo Lockup: Beacon Mark + Wordmark (+ optional tagline).
 */
export function YodelLogoHorizontal({
  markSize = 34,
  showTagline = false,
  variant,
}: {
  markSize?: number;
  showTagline?: boolean;
  variant?: BrandVariant;
}) {
  const { theme } = useYodelTheme();
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
      <YodelBeaconMark size={markSize} variant={variant} />
      <View>
        <YodelWordmark height={Math.round(markSize * 0.62)} />
        {showTagline ? (
          <Text
            style={{
              color: theme.beacon,
              fontSize: 9,
              fontWeight: '800',
              letterSpacing: 2.2,
              marginTop: 1,
            }}
          >
            VOICE MESH RADIO
          </Text>
        ) : null}
      </View>
    </View>
  );
}

/**
 * Vertical Stacked Logo Lockup: Beacon Mark above Wordmark + Tagline.
 */
export function YodelLogoVertical({
  markSize = 68,
  showTagline = true,
  variant,
}: {
  markSize?: number;
  showTagline?: boolean;
  variant?: BrandVariant;
}) {
  const { theme } = useYodelTheme();
  return (
    <View style={{ alignItems: 'center', gap: 10 }}>
      <YodelBeaconMark size={markSize} variant={variant} />
      <YodelWordmark height={Math.round(markSize * 0.38)} />
      {showTagline ? (
        <Text
          style={{
            color: theme.beacon,
            fontSize: 11,
            fontWeight: '800',
            letterSpacing: 3,
          }}
        >
          VOICE MESH RADIO
        </Text>
      ) : null}
    </View>
  );
}
