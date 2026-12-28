import React from 'react';
import Svg, { Circle, Path, Rect } from 'react-native-svg';

export type YodelIconName = 'ptt' | 't1000e' | 'helmet' | 'pebble' | 'wake' | 'relay' | 'sun' | 'moon';

/**
 * Core Voice Mesh Radio SVG Iconography (24px grid · 2px rounded strokes).
 */
export function YodelIcon({
  name,
  size = 20,
  color = '#F4F7FA',
}: {
  name: YodelIconName;
  size?: number;
  color?: string;
}) {
  switch (name) {
    case 'ptt':
      return (
        <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
          <Rect x={9} y={3} width={6} height={11} rx={3} stroke={color} strokeWidth={2} />
          <Path d="M5.5 11.5C5.5 15.09 8.41 18 12 18C15.59 18 18.5 15.09 18.5 11.5" stroke={color} strokeWidth={2} strokeLinecap="round" />
          <Path d="M12 18V21.5M9 21.5H15" stroke={color} strokeWidth={2} strokeLinecap="round" />
        </Svg>
      );
    case 't1000e':
      return (
        <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
          <Rect x={4} y={5} width={16} height={14} rx={4} stroke={color} strokeWidth={2} />
          <Circle cx={12} cy={12} r={1.6} fill={color} />
          <Path d="M8.8 9.6C7.8 10.9 7.8 13.1 8.8 14.4M15.2 9.6C16.2 10.9 16.2 13.1 15.2 14.4" stroke={color} strokeWidth={1.8} strokeLinecap="round" />
        </Svg>
      );
    case 'helmet':
      return (
        <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
          <Path d="M4.5 14V12C4.5 7.86 7.86 4.5 12 4.5C16.14 4.5 19.5 7.86 19.5 12V14" stroke={color} strokeWidth={2} strokeLinecap="round" />
          <Rect x={3.5} y={13} width={3.5} height={6} rx={1.5} stroke={color} strokeWidth={2} />
          <Rect x={17} y={13} width={3.5} height={6} rx={1.5} stroke={color} strokeWidth={2} />
        </Svg>
      );
    case 'pebble':
      return (
        <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
          <Rect x={7} y={6} width={10} height={12} rx={2.5} stroke={color} strokeWidth={2} />
          <Path d="M9 6V3.5H15V6M9 18V20.5H15V18" stroke={color} strokeWidth={2} strokeLinecap="round" />
          <Path d="M18.5 9.5V14.5" stroke={color} strokeWidth={2} strokeLinecap="round" />
        </Svg>
      );
    case 'wake':
      return (
        <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
          <Circle cx={12} cy={12} r={2.4} fill={color} />
          <Path d="M12 3.5V6.5M12 17.5V20.5M3.5 12H6.5M17.5 12H20.5M6 6L8.2 8.2M15.8 15.8L18 18M18 6L15.8 8.2M8.2 15.8L6 18" stroke={color} strokeWidth={2} strokeLinecap="round" />
        </Svg>
      );
    case 'relay':
      return (
        <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
          <Circle cx={12} cy={10} r={1.8} fill={color} />
          <Path d="M12 12V20.5M8.5 20.5H15.5M9.5 16H14.5" stroke={color} strokeWidth={2} strokeLinecap="round" />
          <Path d="M8.5 7.2C10.4 5.4 13.6 5.4 15.5 7.2M6 4.8C9.3 1.9 14.7 1.9 18 4.8" stroke="#FF6A2B" strokeWidth={1.8} strokeLinecap="round" />
        </Svg>
      );
    case 'sun':
      return (
        <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
          <Circle cx={12} cy={12} r={4} stroke={color} strokeWidth={2} />
          <Path d="M12 2.5V5M12 19V21.5M2.5 12H5M19 12H21.5M5.3 5.3L7.1 7.1M16.9 16.9L18.7 18.7M18.7 5.3L16.9 7.1M7.1 16.9L5.3 18.7" stroke={color} strokeWidth={2} strokeLinecap="round" />
        </Svg>
      );
    case 'moon':
      return (
        <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
          <Path d="M19.5 14.5A7.5 7.5 0 0 1 9.5 4.5a7.5 7.5 0 1 0 10 10Z" stroke={color} strokeWidth={2} strokeLinejoin="round" />
        </Svg>
      );
  }
}
