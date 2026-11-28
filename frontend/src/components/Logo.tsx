import { View } from 'react-native';
import Svg, { Path, Rect } from 'react-native-svg';

import { Text } from './ui';

/** App icon geometry from the brand brief (viewBox 0 0 120 120); same as misc/logo/tindapal-icon.svg. */
export function LogoIcon({ size = 96 }: { size?: number }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 120 120" accessibilityElementsHidden>
      <Rect x={0} y={0} width={120} height={120} rx={28} fill="#0F6B5C" />
      {[16, 38, 60, 82].map((x, i) => (
        <Path key={x} d={`M${x} 20 h22 v22 a11 11 0 0 1 -22 0 z`} fill={i % 2 ? '#FFF6E0' : '#F5B82E'} />
      ))}
      <Rect x={24} y={60} width={72} height={42} rx={7} fill="#FFF6E0" />
      <Rect x={34} y={82} width={13} height={13} rx={3} fill="#0F6B5C" />
      <Rect x={53.5} y={74} width={13} height={21} rx={3} fill="#E09A12" />
      <Rect x={73} y={66} width={13} height={29} rx={3} fill="#E4572E" />
    </Svg>
  );
}

/** "Tinda" teal + "Pal" dark amber. Large text only (amber is ~3:1 on cream). */
export function Wordmark() {
  return (
    <View accessible accessibilityRole="header" accessibilityLabel="TindaPal">
      <Text weight="heading" className="text-5xl leading-[56px]">
        <Text weight="heading" className="text-brand">
          Tinda
        </Text>
        <Text weight="heading" className="text-accent-ink">
          Pal
        </Text>
      </Text>
    </View>
  );
}
