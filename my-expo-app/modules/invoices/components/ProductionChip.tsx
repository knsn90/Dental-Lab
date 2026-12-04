/**
 * Ekstre: iş üretim durumu rozeti — "Üretimde" (bilgi mavisi) / "Teslim edildi" (yeşil).
 * U.chipTones koyu temada kendi döner (yarı saydam zemin + açık metin).
 */
import React from 'react';
import { View, Text } from 'react-native';
import { autoT } from '../../../core/i18n/autoTranslate';
import { useInkUI } from '../../../core/theme/inkScale';
import type { ProductionState } from '../lib/statementJobFilter';

export function ProductionChip({ state }: { state: ProductionState }) {
  const U = useInkUI();
  const tone = state === 'delivered' ? U.chipTones.success : U.chipTones.info;
  return (
    <View style={{ paddingHorizontal: 8, paddingVertical: 3, borderRadius: 999, backgroundColor: tone.bg }}>
      <Text style={{ fontSize: 10, fontWeight: '600', color: tone.fg }}>
        {state === 'delivered' ? autoT('Teslim edildi') : autoT('Üretimde')}
      </Text>
    </View>
  );
}
