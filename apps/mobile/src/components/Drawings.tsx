import { useId } from 'react';
import { View } from 'react-native';
import Svg, { Circle, ClipPath, Defs, Ellipse, G, Path, Rect } from 'react-native-svg';
import { avatarLook } from '../lib/avatar';
import { IconGlyph } from './icons';

/**
 * Building Desk's own drawings, the same as on the design canvas: faces for people, the
 * technician at three moments, and pictures for empty screens. All decoration: the text next to
 * them says what they show, so screen readers skip them.
 */

const INK = '#121722';
const BRAND = '#1F4BFF';
const NAVY = '#1A2A6B';
const TECH_SKIN = '#8D5A3B';

const hidden = {
  accessibilityElementsHidden: true,
  importantForAccessibility: 'no-hide-descendants',
} as const;

// Faces -------------------------------------------------------------------------------------

const HAIR_BACK = {
  long: 'M19 30c0-9 6-15 13-15s13 6 13 15v13H19z',
  bob: 'M19.5 31c0-9.5 5.8-15.5 12.5-15.5S44.5 21.5 44.5 31v6h-25z',
} as const;
const FRINGE = {
  short: 'M20.8 26.5c.4-7 5.2-12 11.2-12s10.8 5 11.2 12c-3-3.2-6.8-5-11.2-5s-8.2 1.8-11.2 5z',
  long: 'M21 26c1-6.2 5.2-10.4 11-10.4S42 19.8 43 26c-4-1.8-7.5-4.6-9.6-7-2.4 3.2-7 6-12.4 7z',
  bob: 'M21 26.5c.8-6.5 5.2-10.8 11-10.8s10.2 4.3 11 10.8c-3.6-.4-7-2.4-9-5-2.6 3-7.6 5-13 5z',
  bun: 'M20.8 26.5c.4-7 5.2-12 11.2-12s10.8 5 11.2 12c-3-3.2-6.8-5-11.2-5s-8.2 1.8-11.2 5z',
} as const;
const CURLS = [
  [23, 21],
  [28, 16.5],
  [34, 15.5],
  [39.5, 18],
  [42.5, 23.5],
  [21, 26.5],
] as const;

/** A drawn face, picked from the name. Technicians wear the Building Desk cap. */
export function DrawnAvatar({
  name,
  size = 40,
  technician = false,
}: {
  name: string;
  size?: number;
  technician?: boolean;
}) {
  const look = avatarLook(name);
  const clip = `avatar-${useId().replace(/[^a-zA-Z0-9]/g, '')}`;
  return (
    <View {...hidden} style={{ width: size, height: size }}>
      <Svg width={size} height={size} viewBox="0 0 64 64">
        <Defs>
          <ClipPath id={clip}>
            <Circle cx="32" cy="32" r="32" />
          </ClipPath>
        </Defs>
        <G clipPath={`url(#${clip})`}>
          <Circle cx="32" cy="32" r="32" fill={technician ? '#E7ECFF' : look.background} />
          {look.style === 'long' || look.style === 'bob' ? (
            <Path d={HAIR_BACK[look.style]} fill={look.hair} />
          ) : null}
          <Path d="M11 66c0-12 9.5-19 21-19s21 7 21 19z" fill={technician ? BRAND : look.shirt} />
          <Path
            d="M27.5 47 32 53l4.5-6"
            fill="none"
            stroke="#FFFFFF"
            strokeWidth={2}
            strokeLinejoin="round"
            opacity={0.85}
          />
          <Rect x="28" y="36" width="8" height="10" rx="3" fill={look.skin} />
          <Circle cx="32" cy="27" r="11" fill={look.skin} />
          {look.style === 'curly' ? (
            CURLS.map(([cx, cy]) => (
              <Circle key={`${cx}-${cy}`} cx={cx} cy={cy} r={5} fill={look.hair} />
            ))
          ) : (
            <Path d={FRINGE[look.style]} fill={look.hair} />
          )}
          {look.style === 'bun' ? <Circle cx="32" cy="13" r="5" fill={look.hair} /> : null}
          {technician ? (
            <G>
              <Path d="M20.5 25a11.5 10.5 0 0 1 23 0z" fill={BRAND} />
              <Path d="M33 24.2h13.5a1.6 1.6 0 0 1 0 3.2H33z" fill="#1535C9" />
              <Circle cx="32" cy="19.5" r="2" fill="#FFFFFF" />
            </G>
          ) : null}
          <Circle cx="28" cy="28.5" r="1.4" fill={INK} />
          <Circle cx="36" cy="28.5" r="1.4" fill={INK} />
          <Path
            d="M28.8 32.6c1.7 1.5 4.7 1.5 6.4 0"
            fill="none"
            stroke={INK}
            strokeWidth={1.5}
            strokeLinecap="round"
          />
        </G>
      </Svg>
    </View>
  );
}

// The technician ------------------------------------------------------------------------------

function Limb({ d, color = BRAND, width = 8 }: { d: string; color?: string; width?: number }) {
  return (
    <Path
      d={d}
      fill="none"
      stroke={color}
      strokeWidth={width}
      strokeLinecap="round"
      strokeLinejoin="round"
    />
  );
}

const Shoe = ({ x, y }: { x: number; y: number }) => (
  <Rect x={x} y={y} width={14} height={6} rx={3} fill={INK} />
);

function TechHead() {
  return (
    <G>
      <Circle cx="60" cy="30" r="12" fill={TECH_SKIN} />
      <Path d="M47.5 28a12.5 11.5 0 0 1 25 0z" fill={BRAND} />
      <Path d="M61 27.2h14a1.8 1.8 0 0 1 0 3.6H61z" fill="#1535C9" />
      <Circle cx="60" cy="22" r="2.1" fill="#FFFFFF" />
      <Circle cx="56" cy="32" r="1.4" fill={INK} />
      <Circle cx="64" cy="32" r="1.4" fill={INK} />
      <Path
        d="M56.8 36c1.7 1.4 4.7 1.4 6.4 0"
        fill="none"
        stroke={INK}
        strokeWidth={1.5}
        strokeLinecap="round"
      />
    </G>
  );
}

function TechTorso() {
  return (
    <G>
      <Rect x="44" y="44" width="32" height="42" rx="11" fill={BRAND} />
      <Rect x="51" y="52" width="18" height="12" rx="3" fill="#3D64FF" />
      <Path d="M51 52 56 44M69 52 64 44" stroke="#3D64FF" strokeWidth={3} strokeLinecap="round" />
      <Rect x="44" y="74" width="32" height="5" fill={NAVY} />
      <Rect x="58" y="74" width="5" height="5" rx="1" fill="#FFC46B" />
    </G>
  );
}

export type TechnicianPose = 'walk' | 'work' | 'fixed';

/** The technician: on the way with a toolbox, at work with a wrench, or done with a thumbs up. */
export function Technician({ pose, height = 120 }: { pose: TechnicianPose; height?: number }) {
  return (
    <View {...hidden} style={{ width: height * 0.8, height }}>
      <Svg width={height * 0.8} height={height} viewBox="0 0 120 150">
        <Ellipse cx="60" cy="142" rx="34" ry="5" fill="rgba(18,23,34,0.12)" />
        {pose === 'walk' ? (
          <G>
            <Limb d="M53 84l-7 26 -4 26" color={NAVY} width={10} />
            <Limb d="M67 84l6 26 9 24" color={NAVY} width={10} />
            <Shoe x={36} y={134} />
            <Shoe x={78} y={132} />
            <Limb d="M47 52l-9 14 -2 14" />
            <TechTorso />
            <Limb d="M73 52l8 14 2 12" />
            <Circle cx="83" cy="80" r="4" fill={TECH_SKIN} />
            <Path
              d="M76 84h22a3 3 0 0 1 3 3v15a3 3 0 0 1-3 3H76a3 3 0 0 1-3-3V87a3 3 0 0 1 3-3z"
              fill="#FF6A3D"
            />
            <Path
              d="M81 84v-3.5a2 2 0 0 1 2-2h8a2 2 0 0 1 2 2V84"
              fill="none"
              stroke="#C2410C"
              strokeWidth={2.5}
            />
            <Path d="M73 93h28" stroke="#C2410C" strokeWidth={2} />
            <TechHead />
          </G>
        ) : pose === 'work' ? (
          <G>
            <Limb d="M53 84l-5 50" color={NAVY} width={10} />
            <Limb d="M67 84l6 50" color={NAVY} width={10} />
            <Shoe x={40} y={132} />
            <Shoe x={68} y={132} />
            <Limb d="M47 54l-8 16 6 10" />
            <TechTorso />
            <Limb d="M73 52l12-8 6-12" />
            <Circle cx="92" cy="30" r="4" fill={TECH_SKIN} />
            <IconGlyph name="other" x={86} y={6} size={27.6} color="#4A5160" tint="#ECE9E3" />
            <Path
              d="M108 14l6-4M110 22l7 1M104 6l2-6"
              stroke="#FF6A3D"
              strokeWidth={2.5}
              strokeLinecap="round"
            />
            <TechHead />
          </G>
        ) : (
          <G>
            <Limb d="M53 84l-3 50" color={NAVY} width={10} />
            <Limb d="M67 84l3 50" color={NAVY} width={10} />
            <Shoe x={42} y={132} />
            <Shoe x={64} y={132} />
            <Limb d="M47 52l-10 12 6 12" />
            <TechTorso />
            <Limb d="M73 52l10-10 2-14" />
            <Rect x="80" y="18" width="10" height="11" rx="4" fill={TECH_SKIN} />
            <Rect x="83" y="10" width="4.5" height="10" rx="2.2" fill={TECH_SKIN} />
            <TechHead />
            <Circle cx="22" cy="40" r="13" fill="#1E8E5A" />
            <Path
              d="m16.5 40 4 4 7.5-8"
              fill="none"
              stroke="#FFFFFF"
              strokeWidth={3}
              strokeLinecap="round"
              strokeLinejoin="round"
            />
            <Path
              d="M104 46l3-6M108 56h7M98 40l-1-7"
              stroke="#1E8E5A"
              strokeWidth={2.5}
              strokeLinecap="round"
            />
          </G>
        )}
      </Svg>
    </View>
  );
}

// Empty screens -------------------------------------------------------------------------------

export type SpotKind = 'fixed' | 'offline' | 'search';

/** A small picture for an empty or waiting screen. */
export function Spot({ kind, width = 160 }: { kind: SpotKind; width?: number }) {
  return (
    <View {...hidden} style={{ width, height: width * 0.75 }}>
      <Svg width={width} height={width * 0.75} viewBox="0 0 160 120">
        <Ellipse cx="80" cy="108" rx="56" ry="7" fill="rgba(18,23,34,0.08)" />
        {kind === 'fixed' ? (
          <G>
            <Rect
              x="44"
              y="30"
              width="52"
              height="76"
              rx="4"
              fill="#FFFFFF"
              stroke="#D9D3C7"
              strokeWidth={2}
            />
            <Rect x="44" y="26" width="52" height="8" rx="3" fill={BRAND} />
            {[0, 1, 2, 3].flatMap((r) =>
              [0, 1, 2].map((c) => (
                <Rect
                  key={`${r}-${c}`}
                  x={51 + c * 14}
                  y={40 + r * 14}
                  width={9}
                  height={8}
                  rx={2}
                  fill={r === 1 && c === 1 ? '#1E8E5A' : '#C9D6F7'}
                />
              )),
            )}
            <Rect x="64" y="94" width="12" height="12" rx="2" fill={BRAND} />
            <Circle cx="104" cy="34" r="15" fill="#1E8E5A" />
            <Path
              d="m97.5 34 4.5 4.5 8.5-9"
              fill="none"
              stroke="#FFFFFF"
              strokeWidth={3.2}
              strokeLinecap="round"
              strokeLinejoin="round"
            />
            <Path d="M30 106c0-12 4-20 10-24-1 9-3 17-10 24z" fill="#7CC4A0" />
            <Path d="M30 106c-4-8-4-15-1-20 3 6 3 13 1 20z" fill="#4FA77C" />
            <Path
              d="M124 58l4-3M126 66h5M118 52l1-5"
              stroke="#FFC46B"
              strokeWidth={2.5}
              strokeLinecap="round"
            />
          </G>
        ) : kind === 'offline' ? (
          <G>
            <Path
              d="M48 82h62a18 18 0 0 0 0-36 26 26 0 0 0-50-4 20 20 0 0 0-12 40z"
              fill="#FFFFFF"
              stroke="#C9D0DE"
              strokeWidth={2.5}
              strokeDasharray="6 5"
            />
            <Path
              d="M60 70 92 54 84 82l-7-8z"
              fill="#E7ECFF"
              stroke={BRAND}
              strokeWidth={2.2}
              strokeLinejoin="round"
            />
            <Path d="m77 74 15-20" stroke={BRAND} strokeWidth={2.2} strokeLinecap="round" />
            <Circle cx="114" cy="86" r="13" fill="#FFF0C7" stroke="#9A6A00" strokeWidth={2.2} />
            <Path
              d="M114 79v7l4 3"
              stroke="#9A6A00"
              strokeWidth={2.2}
              strokeLinecap="round"
              fill="none"
            />
          </G>
        ) : (
          <G>
            <Rect
              x="40"
              y="22"
              width="56"
              height="74"
              rx="6"
              fill="#FFFFFF"
              stroke="#D9D3C7"
              strokeWidth={2}
            />
            <Path
              d="M50 38h36M50 50h28M50 62h32"
              stroke="#E4E0D8"
              strokeWidth={5}
              strokeLinecap="round"
            />
            <Circle cx="96" cy="66" r="20" fill="#E7ECFF" stroke={BRAND} strokeWidth={4} />
            <Path d="m110 81 14 14" stroke={BRAND} strokeWidth={7} strokeLinecap="round" />
            <Path
              d="M91 61a5 5 0 1 1 7 4.6c-1.4.6-2 1.6-2 3V70M96 76h.01"
              fill="none"
              stroke={BRAND}
              strokeWidth={3}
              strokeLinecap="round"
            />
          </G>
        )}
      </Svg>
    </View>
  );
}
