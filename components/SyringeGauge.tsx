import React, { useState } from 'react';
import { Text, View } from 'react-native';
import Svg, { Line, Rect, Text as SvgText, Path } from 'react-native-svg';
import { useColors } from '@/hooks/useColors';

/**
 * Picture of a U-100 insulin syringe filled to `units`, so the user can match
 * the draw by eye. Display only — the number comes from what the user entered.
 */
export function SyringeGauge({
  units,
  capacityUnits = 100,
  color,
}: {
  units: number;
  capacityUnits?: 50 | 100;
  color?: string;
}) {
  const colors = useColors();
  const [width, setWidth] = useState(320);
  const fill = color ?? colors.primary;
  const valid = Number.isFinite(units) && units > 0;
  const over = valid && units > capacityUnits;
  const shown = Math.max(0, Math.min(units, capacityUnits));

  // Geometry
  const needle = 34;
  const flange = 10;
  const left = flange + 6;
  const right = width - needle - 4;
  const barrelW = right - left;
  const top = 18;
  const h = 34;
  const x = (u: number) => left + (u / capacityUnits) * barrelW;
  const minor = capacityUnits === 50 ? 1 : 2;
  const ticks: number[] = [];
  for (let u = 0; u <= capacityUnits; u += minor) ticks.push(u);

  return (
    <View onLayout={(e) => setWidth(Math.max(220, e.nativeEvent.layout.width))} accessible accessibilityLabel={valid ? `Syringe filled to ${units.toFixed(1)} units of ${capacityUnits}` : 'Empty syringe'}>
      <View style={{ flexDirection: 'row', alignItems: 'baseline', gap: 8, marginBottom: 6 }}>
        <Text style={{ fontSize: 28, fontFamily: 'Inter_700Bold', color: over ? colors.destructive : colors.foreground }}>
          {valid ? `${Math.round(units * 10) / 10} units` : '— units'}
        </Text>
        <Text style={{ fontSize: 14, fontFamily: 'Inter_500Medium', color: colors.mutedForeground }}>
          {valid ? `${(units / 100).toFixed(3).replace(/0+$/, '').replace(/\.$/, '')} mL` : ''} · {capacityUnits === 50 ? '0.5 mL' : '1 mL'} syringe
        </Text>
      </View>
      <Svg width={width} height={top + h + 22}>
        {/* plunger flange */}
        <Rect x={0} y={top - 4} width={flange} height={h + 8} rx={2} fill={colors.mutedForeground} opacity={0.5} />
        {/* barrel */}
        <Rect x={left} y={top} width={barrelW} height={h} rx={6} fill={colors.card} stroke={colors.border} strokeWidth={1.5} />
        {/* liquid */}
        {valid ? <Rect x={left} y={top + 1} width={Math.max(0, x(shown) - left)} height={h - 2} rx={5} fill={fill} opacity={0.35} /> : null}
        {/* plunger stopper at the draw line */}
        {valid ? <Rect x={x(shown) - 2} y={top - 2} width={4} height={h + 4} rx={1} fill={over ? colors.destructive : fill} /> : null}
        {/* ticks */}
        {ticks.map((u) => {
          const major = u % 10 === 0;
          const mid = !major && u % 5 === 0;
          const len = major ? 14 : mid ? 10 : 6;
          return <Line key={u} x1={x(u)} y1={top} x2={x(u)} y2={top + len} stroke={colors.foreground} strokeWidth={major ? 1.4 : 0.8} opacity={0.7} />;
        })}
        {ticks.filter((u) => u % (capacityUnits === 50 ? 10 : 20) === 0).map((u) => (
          <SvgText key={`l${u}`} x={x(u)} y={top + h + 16} fontSize={11} fontFamily="Inter_500Medium, Inter, system-ui, sans-serif" fill={colors.mutedForeground} textAnchor="middle">{u}</SvgText>
        ))}
        {/* hub + needle */}
        <Path d={`M ${right} ${top + 8} L ${right + 12} ${top + 12} L ${right + 12} ${top + h - 12} L ${right} ${top + h - 8} Z`} fill={colors.mutedForeground} opacity={0.6} />
        <Line x1={right + 12} y1={top + h / 2} x2={width - 2} y2={top + h / 2} stroke={colors.mutedForeground} strokeWidth={1.5} />
      </Svg>
      {over ? (
        <Text style={{ fontSize: 13, fontFamily: 'Inter_600SemiBold', color: colors.destructive, marginTop: 4 }}>
          That’s more than this syringe holds — check your numbers.
        </Text>
      ) : null}
    </View>
  );
}
