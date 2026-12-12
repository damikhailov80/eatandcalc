import {
  energyCheck,
  formatInt,
  macrosForKcal,
  type FamilyMemberInput,
  type MacroShares,
  type Nutrients,
} from '@eatandcalc/shared';
import { Pressable, StyleSheet, View } from 'react-native';

import { Button, Card, MemberAvatar, SegmentedControl, Stepper, Text, TextField } from '@/components/ui';
import { colors, fonts, macroColors, memberColors, radii, spacing } from '@/theme';

const SEX_OPTIONS = [
  { value: 'male', label: 'Мужской' },
  { value: 'female', label: 'Женский' },
] as const;

const COLOR_NAMES: Record<string, string> = {
  '#2F5D9E': 'Синий',
  '#A3456F': 'Малиновый',
  '#2E7D4F': 'Зелёный',
  '#9A6416': 'Охра',
};

type NormRow = {
  key: keyof Nutrients;
  label: string;
  unit: string;
  step: number;
  /** kcal per gram for the "N ккал" sublabel; null for the kcal row itself. */
  kcalPerG: number | null;
};

const NORM_ROWS: NormRow[] = [
  { key: 'kcal', label: 'Калории', unit: 'ккал', step: 50, kcalPerG: null },
  { key: 'protein', label: 'Белки', unit: 'г', step: 5, kcalPerG: 4 },
  { key: 'fat', label: 'Жиры', unit: 'г', step: 5, kcalPerG: 9 },
  { key: 'carbs', label: 'Углеводы', unit: 'г', step: 5, kcalPerG: 4 },
];

const percent = (share: number) => `${Math.round(share * 100)}%`;

type Identity = Pick<FamilyMemberInput, 'name' | 'sex' | 'color'>;

export type MemberIdentityFormProps<T extends Identity> = {
  value: T;
  onChange: (value: T) => void;
};

/** MemberEdit mockup top: avatar + name, sex and color. */
export function MemberIdentityForm<T extends Identity>({ value, onChange }: MemberIdentityFormProps<T>) {
  const set = <K extends keyof Identity>(key: K, v: T[K]) => onChange({ ...value, [key]: v });

  return (
    <>
      <View style={styles.identity}>
        <MemberAvatar name={value.name} color={value.color} size={64} />
        <TextField
          label="Имя"
          value={value.name}
          onChangeText={(t) => set('name', t)}
          placeholder="Например, Анна"
          maxLength={40}
          autoCapitalize="words"
          style={styles.flex}
        />
      </View>

      <View style={styles.sexRow}>
        <SegmentedControl
          options={SEX_OPTIONS}
          value={value.sex}
          onChange={(v) => set('sex', v)}
          accessibilityLabel="Пол"
          style={styles.flex}
        />
        <View accessibilityRole="radiogroup" accessibilityLabel="Цвет профиля" style={styles.swatches}>
          {memberColors.map((c) => {
            const selected = c === value.color;
            return (
              <Pressable
                key={c}
                accessibilityRole="radio"
                accessibilityLabel={COLOR_NAMES[c]}
                accessibilityState={{ checked: selected }}
                hitSlop={4}
                onPress={() => set('color', c)}
                style={[styles.swatch, { backgroundColor: c, borderColor: selected ? colors.text : colors.surface }]}
              />
            );
          })}
        </View>
      </View>
    </>
  );
}

export type NormsFormProps = {
  value: Nutrients;
  onChange: (value: Nutrients) => void;
  /** Macro split for the suggested macros when they don't match the kcal. */
  basis: MacroShares;
};

/** MemberEdit mockup norms: norm steppers, the macro energy check and a macro suggestion for the kcal. */
export function NormsForm({ value, onChange, basis }: NormsFormProps) {
  const setNorm = (key: keyof Nutrients, v: number) => onChange({ ...value, [key]: v });

  const check = energyCheck(value);
  const suggested = !check.close && value.kcal > 0 ? macrosForKcal(value.kcal, basis) : null;
  const suggestion =
    suggested &&
    (suggested.protein !== value.protein || suggested.fat !== value.fat || suggested.carbs !== value.carbs)
      ? suggested
      : null;
  const diffAbs = formatInt(Math.abs(check.diff));
  const diffText = check.close
    ? `Нормы согласованы: разница с калориями ${diffAbs} ккал`
    : `БЖУ дают на ${diffAbs} ккал ${check.diff > 0 ? 'меньше' : 'больше'}, чем норма калорий`;

  return (
    <>
      <Card style={styles.normsCard}>
        <View style={styles.normsHead}>
          <Text variant="h3">Дневные нормы</Text>
          <Text variant="caption">Укажите значения от врача, диетолога или своего расчёта</Text>
        </View>
        {NORM_ROWS.map((row) => (
          <View key={row.key} style={styles.normRow}>
            <View style={[styles.dot, { backgroundColor: macroColors[row.key] }]} />
            <View style={styles.flex}>
              <Text variant="bodyStrong">{row.label}</Text>
              <Text variant="caption">
                {row.kcalPerG === null ? 'в день' : `${formatInt(value[row.key] * row.kcalPerG)} ккал`}
              </Text>
            </View>
            <Stepper
              label={row.label}
              value={value[row.key]}
              onChange={(v) => setNorm(row.key, v)}
              step={row.step}
              unit={row.unit}
              inputWidth={row.key === 'kcal' ? 52 : 38}
            />
          </View>
        ))}
      </Card>

      <Card style={styles.energy}>
        <View style={styles.energyHead}>
          <Text variant="bodyStrong" style={styles.flex}>Энергия из БЖУ</Text>
          <Text variant="bodyStrong">{formatInt(check.fromMacros)} ккал</Text>
        </View>
        <View style={styles.split}>
          <View style={{ flex: check.shares.protein, backgroundColor: macroColors.protein }} />
          <View style={{ flex: check.shares.fat, backgroundColor: macroColors.fat }} />
          <View style={{ flex: check.shares.carbs, backgroundColor: macroColors.carbs }} />
        </View>
        <View style={styles.legend}>
          <Text variant="caption" color={colors.textSecondary}>Белки {percent(check.shares.protein)}</Text>
          <Text variant="caption" color={colors.textSecondary}>Жиры {percent(check.shares.fat)}</Text>
          <Text variant="caption" color={colors.textSecondary}>Углеводы {percent(check.shares.carbs)}</Text>
        </View>
        <View style={[styles.note, { backgroundColor: check.close ? colors.primarySoft : colors.warnSoft }]}>
          <Text variant="caption" style={styles.noteText} color={check.close ? colors.primaryDark : colors.warn}>
            {diffText}
          </Text>
        </View>
        {suggestion && (
          <View style={styles.suggestion}>
            <Text variant="bodyStrong" style={[styles.flex, styles.tabular]}>
              {`Б ${formatInt(suggestion.protein)} · Ж ${formatInt(suggestion.fat)} · У ${formatInt(suggestion.carbs)}`}
            </Text>
            <Button
              title="Применить"
              variant="soft"
              accessibilityLabel={`Применить БЖУ: белки ${suggestion.protein} г, жиры ${suggestion.fat} г, углеводы ${suggestion.carbs} г`}
              onPress={() => onChange(suggestion)}
            />
          </View>
        )}
      </Card>
    </>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  identity: { flexDirection: 'row', alignItems: 'flex-end', gap: 14 },
  sexRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
  swatches: { flexDirection: 'row', gap: spacing.xs },
  swatch: { width: 36, height: 36, borderRadius: 18, borderWidth: 3 },
  normsCard: { padding: 0, overflow: 'hidden' },
  normsHead: { paddingTop: 14, paddingHorizontal: spacing.lg, paddingBottom: spacing.sm, gap: 2 },
  normRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingVertical: 10,
    paddingLeft: spacing.lg,
    paddingRight: spacing.sm,
    borderTopWidth: 1,
    borderTopColor: colors.divider,
  },
  dot: { width: 10, height: 10, borderRadius: 3 },
  energy: { gap: 10 },
  energyHead: { flexDirection: 'row', alignItems: 'baseline', gap: 6 },
  split: { flexDirection: 'row', height: 10, borderRadius: radii.pill, overflow: 'hidden', gap: 2, backgroundColor: colors.track },
  legend: { flexDirection: 'row', gap: spacing.md },
  note: { borderRadius: radii.sm, paddingVertical: spacing.sm, paddingHorizontal: 10 },
  noteText: { fontFamily: fonts.bodySemibold },
  suggestion: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
  tabular: { fontVariant: ['tabular-nums'] },
});
