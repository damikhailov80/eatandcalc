import {
  dayStatus,
  eatenByDay,
  energyShares,
  formatDayMonthShort,
  formatDayTitle,
  formatInt,
  formatKcal,
  formatKg,
  formatKgChange,
  formatMonthShort,
  formatMonthYear,
  fromISODate,
  familyNormOn,
  periodSummary,
  skippedDaysOf,
  todayISO,
  weightPeriod,
  type DayStatus,
  type FamilyMemberDto,
  type Nutrients,
} from '@eatandcalc/shared';
import { useQuery } from '@tanstack/react-query';
import { router } from 'expo-router';
import { useCallback, useMemo, useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, View } from 'react-native';

import { MonthGrid, type DayMark } from '@/components/day/MonthGrid';
import { BarChart } from '@/components/stats/BarChart';
import { WeightChart } from '@/components/stats/WeightChart';
import { Button, Card, Chip, ChipRow, MemberAvatar, ProgressBar, Screen, StateMessage, Text } from '@/components/ui';
import { api } from '@/lib/api';
import { monthDays, monthOf, useMonthGridMeals } from '@/lib/day';
import { queryKeys } from '@/lib/query';
import { colors, fonts, macroColors, radii, spacing } from '@/theme';

const FAMILY = 'family';
const MONTHS_BACK = 5;

const STATUS_COLOR: Record<DayStatus, string> = { ok: colors.primary, over: colors.over, under: colors.under };
const FLAG_COLOR: Record<DayStatus, string> = {
  ok: colors.primaryDark,
  over: colors.over,
  under: colors.textSecondary,
};
const STATUS_MARK: Record<DayStatus, DayMark> = {
  ok: { color: colors.primary },
  over: { color: colors.over },
  under: { color: colors.under, ring: true },
};

const MACROS = [
  { key: 'protein', name: 'Белки', short: 'Б' },
  { key: 'fat', name: 'Жиры', short: 'Ж' },
  { key: 'carbs', name: 'Углеводы', short: 'У' },
] as const;

const bju = (n: Nutrients) => `Б ${formatInt(n.protein)} · Ж ${formatInt(n.fat)} · У ${formatInt(n.carbs)} г`;
const share = (value: number, norm: number) => (norm > 0 ? value / norm : 0);
const kcalDiff = (eaten: number, norm: number) => {
  const d = Math.round(eaten - norm);
  return d < 0 ? `−${formatInt(-d)} ккал` : `+${formatInt(d)} ккал`;
};

/** Nutrition history (mockup `History`): family / member filter, month calendar with day status, charts, past days. */
export default function HistoryScreen() {
  const today = todayISO();
  const [month, setMonth] = useState(() => monthOf(today));
  const [filter, setFilter] = useState(FAMILY);
  const [selectedDay, setSelectedDay] = useState<string | null>(null);
  const [selectedMonth, setSelectedMonth] = useState<string | null>(null);

  const members = useQuery({ queryKey: queryKeys.familyMembers, queryFn: api.familyMembers });
  const meals = useMonthGridMeals(month);
  const rangeFrom = monthOf(today, -MONTHS_BACK);
  const range = useQuery({
    queryKey: queryKeys.mealsRange(rangeFrom, today),
    queryFn: () => api.meals(rangeFrom, today),
  });

  const chosen = useMemo(() => {
    const all = members.data ?? [];
    const one = all.find((m) => m.id === filter);
    return one ? [one] : all;
  }, [members.data, filter]);
  const ids = useMemo(() => new Set(chosen.map((m) => m.id)), [chosen]);
  const normFor = useCallback((d: string) => familyNormOn(chosen, d), [chosen]);
  const skip = useMemo(() => skippedDaysOf(chosen), [chosen]);

  const eaten = useMemo(() => eatenByDay(meals.data ?? [], ids, skip), [meals.data, ids, skip]);
  const days = useMemo(() => monthDays(month), [month]);
  const inMonth = (d: string) => d.startsWith(month.slice(0, 7)) && d < today;
  const summary = periodSummary(eaten, normFor, inMonth);
  // Average norm of the month's days with data; without data, the norm on the month's last past day.
  const norm = summary.days
    ? summary.norm
    : familyNormOn(chosen, days.filter((d) => d < today).at(-1) ?? today, true);
  const status = (d: string) => {
    const n = eaten.get(d);
    return n && d < today ? dayStatus(n.kcal, normFor(d).kcal) : null;
  };
  const past = days
    .filter((d) => d < today && eaten.has(d))
    .reverse()
    .map((d) => ({ date: d, eaten: eaten.get(d)!, status: status(d)!, norm: normFor(d).kcal }));

  const monthly = useMemo(() => {
    const byDay = eatenByDay(range.data ?? [], ids, skip);
    return Array.from({ length: MONTHS_BACK + 1 }, (_, i) => {
      const m = monthOf(today, i - MONTHS_BACK);
      const s = periodSummary(byDay, normFor, (d) => d.startsWith(m.slice(0, 7)) && d < today);
      return { month: m, average: s.average.kcal, norm: s.norm.kcal, days: s.days };
    });
  }, [range.data, ids, skip, normFor, today]);
  const todayNorm = familyNormOn(chosen, today, true);

  const openDay = (date: string) => router.navigate({ pathname: '/', params: { date, at: String(Date.now()) } });

  let body;
  if (members.isPending || (meals.isPending && !meals.data)) {
    body = (
      <View style={styles.loading}>
        <ActivityIndicator color={colors.primary} />
      </View>
    );
  } else if (members.isError || meals.isError) {
    body = (
      <StateMessage
        icon="wifi-off"
        title="Нет связи с сервером"
        text="Приложение работает только онлайн. Проверьте интернет."
        actionTitle="Повторить"
        onAction={() => {
          if (members.isError) members.refetch();
          if (meals.isError) meals.refetch();
        }}
      />
    );
  } else if (!members.data.length) {
    body = (
      <Pressable accessibilityRole="button" onPress={() => router.navigate('/family')}>
        <Card>
          <Text variant="h3">Добавьте членов семьи</Text>
        </Card>
      </Pressable>
    );
  } else {
    const dayBar = selectedDay ? eaten.get(selectedDay) : undefined;
    const monthBar = monthly.find((m) => m.month === selectedMonth);
    body = (
      <>
        {members.data.length > 1 ? (
          <ChipRow>
            <Chip label="Семья" selected={filter === FAMILY} onPress={() => setFilter(FAMILY)} />
            {members.data.map((m) => (
              <Chip key={m.id} label={m.name} selected={filter === m.id} onPress={() => setFilter(m.id)} />
            ))}
          </ChipRow>
        ) : null}

        <Card style={styles.calendar}>
          <MonthGrid
            month={month}
            onMonthChange={(m) => {
              setMonth(m);
              setSelectedDay(null);
            }}
            today={today}
            mark={(d) => {
              const s = status(d);
              return s ? STATUS_MARK[s] : null;
            }}
            onPick={openDay}
          />
          <View style={styles.legend}>
            <Legend mark={STATUS_MARK.ok} label="В норме" />
            <Legend mark={STATUS_MARK.over} label="Превышение" />
            <Legend mark={STATUS_MARK.under} label="Недобор" />
          </View>
        </Card>

        {summary.days ? (
          <>
            <View style={styles.tiles}>
              <Card style={styles.tile}>
                <Text variant="caption">Среднее за день</Text>
                <Text style={styles.tileValue}>{formatKcal(summary.average.kcal)}</Text>
                <Text variant="caption">{`норма ${formatInt(norm.kcal)}`}</Text>
              </Card>
              <Card style={styles.tile}>
                <Text variant="caption">Дней в норме</Text>
                <Text style={styles.tileValue}>{`${summary.ok} из ${summary.days}`}</Text>
                <Text variant="caption">{`↑ ${summary.over} · ↓ ${summary.under}`}</Text>
              </Card>
            </View>

            <Card style={styles.card}>
              <View style={styles.chartHead}>
                <Text variant="h3" style={styles.flex}>Калории по дням</Text>
                <Text style={styles.chartValue} color={colors.textSecondary}>
                  {selectedDay
                    ? `${formatDayMonthShort(fromISODate(selectedDay))} · ${dayBar ? formatKcal(dayBar.kcal) : '—'}`
                    : `норма ${formatInt(norm.kcal)}`}
                </Text>
              </View>
              <BarChart
                bars={days.map((d) => {
                  const n = eaten.get(d);
                  const s = status(d);
                  const num = fromISODate(d).getDate();
                  return {
                    key: d,
                    value: n?.kcal ?? 0,
                    color: s ? STATUS_COLOR[s] : n ? colors.primaryMuted : colors.track,
                    label: num === 1 || num % 10 === 0 ? String(num) : undefined,
                  };
                })}
                norm={norm.kcal}
                selected={selectedDay}
                onSelect={setSelectedDay}
              />
            </Card>

            <Card style={styles.card}>
              <Text variant="h3">Б / Ж / У в среднем за день</Text>
              {MACROS.map(({ key, name }) => {
                const value = summary.average[key];
                const over = norm[key] > 0 && value > norm[key];
                return (
                  <View key={key} style={styles.macro}>
                    <View style={styles.macroHead}>
                      <Text style={styles.macroName} color={over ? colors.over : macroColors[key]}>{name}</Text>
                      <Text style={styles.macroValue}>
                        <Text style={styles.macroValue} color={over ? colors.over : colors.text}>
                          {`${formatInt(value)} г`}
                        </Text>
                        <Text style={styles.macroValue} color={colors.textMuted}>
                          {` / ${formatInt(norm[key])} г`}
                        </Text>
                      </Text>
                    </View>
                    <ProgressBar
                      value={share(value, norm[key])}
                      height={8}
                      color={over ? colors.over : macroColors[key]}
                    />
                  </View>
                );
              })}
            </Card>

            <Card style={styles.card}>
              <Text variant="h3">Доля энергии</Text>
              <EnergyRow label="Съедено" n={summary.average} />
              <EnergyRow label="Норма" n={norm} />
            </Card>
          </>
        ) : (
          <Card>
            <Text color={colors.textMuted}>Нет записей за месяц</Text>
          </Card>
        )}

        <Card style={styles.card}>
          <View style={styles.chartHead}>
            <Text variant="h3" style={styles.flex}>По месяцам</Text>
            <Text style={styles.chartValue} color={colors.textSecondary}>
              {monthBar
                ? `${formatMonthYear(fromISODate(monthBar.month))} · ${
                    monthBar.days ? formatKcal(monthBar.average) : '—'
                  }`
                : 'в среднем за день'}
            </Text>
          </View>
          {range.isPending ? (
            <ActivityIndicator color={colors.primary} />
          ) : range.isError ? (
            <View style={styles.rangeError}>
              <Text color={colors.textMuted} style={styles.flex}>Нет связи с сервером</Text>
              <Button title="Повторить" variant="soft" onPress={() => range.refetch()} />
            </View>
          ) : (
            <BarChart
              bars={monthly.map((m) => ({
                key: m.month,
                value: m.average,
                color: m.days ? STATUS_COLOR[dayStatus(m.average, m.norm)] : colors.track,
                label: formatMonthShort(fromISODate(m.month)),
              }))}
              norm={todayNorm.kcal}
              height={110}
              selected={selectedMonth}
              onSelect={setSelectedMonth}
            />
          )}
        </Card>

        <WeightCard members={chosen} from={rangeFrom} today={today} />

        {past.length ? (
          <>
            <Text variant="h2" style={styles.section}>Прошлые дни</Text>
            {past.map((d) => (
              <Pressable
                key={d.date}
                accessibilityRole="button"
                onPress={() => openDay(d.date)}
                style={({ pressed }) => pressed && styles.pressed}>
                <Card style={styles.day}>
                  <View style={styles.dayHead}>
                    <Text style={styles.dayTitle}>{formatDayTitle(d.date, today)}</Text>
                    <Text style={styles.dayKcal}>
                      <Text style={styles.dayKcal} color={d.status === 'over' ? colors.over : colors.text}>
                        {formatInt(d.eaten.kcal)}
                      </Text>
                      <Text style={styles.dayKcal} color={colors.textMuted}>{` / ${formatInt(d.norm)}`}</Text>
                    </Text>
                  </View>
                  <ProgressBar value={share(d.eaten.kcal, d.norm)} height={6} color={STATUS_COLOR[d.status]} />
                  <View style={styles.dayHead}>
                    <Text variant="caption" style={styles.flex}>{bju(d.eaten)}</Text>
                    <Text
                      style={styles.flag}
                      color={FLAG_COLOR[d.status]}>
                      {d.status === 'ok' ? 'В норме' : kcalDiff(d.eaten.kcal, d.norm)}
                    </Text>
                  </View>
                </Card>
              </Pressable>
            ))}
          </>
        ) : null}
      </>
    );
  }

  return (
    <Screen title="История питания" onBack={() => router.back()}>
      {body}
    </Screen>
  );
}

/** «Вес»: per chosen member with records in `from..today`, the weight line and its change; hidden without records. */
function WeightCard({ members, from, today }: { members: readonly FamilyMemberDto[]; from: string; today: string }) {
  const [selected, setSelected] = useState<{ member: string; date: string } | null>(null);
  const rows = members
    .map((m) => ({ member: m, ...weightPeriod(m.weights, from, today) }))
    .filter((r) => r.points.length);
  if (!rows.length) return null;
  const ticks = Array.from({ length: MONTHS_BACK + 1 }, (_, i) => {
    const m = monthOf(today, i - MONTHS_BACK);
    return [m, formatMonthShort(fromISODate(m))] as const;
  });
  return (
    <Card style={styles.card}>
      <Text variant="h3">Вес</Text>
      {rows.map(({ member, points, last, change }) => {
        const pick = selected?.member === member.id ? points.find((p) => p.date === selected.date) : undefined;
        return (
          <View key={member.id} style={styles.weight}>
            <View style={styles.chartHead}>
              <MemberAvatar name={member.name} color={member.color} size={24} />
              <Text style={styles.weightName} numberOfLines={1}>{member.name}</Text>
              <Text style={styles.chartValue} color={colors.textSecondary}>
                {pick
                  ? `${formatDayMonthShort(fromISODate(pick.date))} · ${formatKg(pick.kg)}`
                  : `${formatKg(last!)} · ${formatKgChange(change)}`}
              </Text>
            </View>
            <WeightChart
              points={points}
              from={from}
              to={today}
              color={member.color}
              height={rows.length > 1 ? 90 : 130}
              ticks={ticks}
              selected={selected?.member === member.id ? selected.date : null}
              onSelect={(date) => setSelected(date ? { member: member.id, date } : null)}
            />
          </View>
        );
      })}
    </Card>
  );
}

function Legend({ mark, label }: { mark: DayMark; label: string }) {
  return (
    <View style={styles.legendItem}>
      <View
        style={[
          styles.legendDot,
          mark.ring ? { borderWidth: 1.5, borderColor: mark.color } : { backgroundColor: mark.color },
        ]}
      />
      <Text variant="caption">{label}</Text>
    </View>
  );
}

function EnergyRow({ label, n }: { label: string; n: Nutrients }) {
  const s = energyShares(n);
  return (
    <View style={styles.energy}>
      <View style={styles.energyHead}>
        <Text style={styles.energyLabel}>{label}</Text>
        <Text variant="caption">
          {MACROS.map(({ key, short }) => `${short} ${formatInt(s[key] * 100)} %`).join(' · ')}
        </Text>
      </View>
      <View style={styles.stack}>
        {MACROS.map(({ key }) =>
          s[key] > 0 ? <View key={key} style={{ flex: s[key], backgroundColor: macroColors[key] }} /> : null,
        )}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  rangeError: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  loading: { paddingVertical: 48, alignItems: 'center' },
  flex: { flex: 1 },
  pressed: { opacity: 0.6 },
  calendar: { padding: spacing.md, gap: spacing.sm },
  legend: { flexDirection: 'row', justifyContent: 'center', gap: spacing.lg },
  legendItem: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  legendDot: { width: 8, height: 8, borderRadius: 4 },
  tiles: { flexDirection: 'row', gap: spacing.md },
  tile: { flex: 1, gap: 2, padding: spacing.md },
  tileValue: { fontFamily: fonts.headingHeavy, fontSize: 20, fontVariant: ['tabular-nums'] },
  card: { gap: spacing.md },
  chartHead: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  chartValue: { fontFamily: fonts.bodyMedium, fontSize: 13, fontVariant: ['tabular-nums'] },
  macro: { gap: 6 },
  macroHead: { flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between' },
  macroName: { fontFamily: fonts.bodySemibold, fontSize: 15 },
  macroValue: { fontFamily: fonts.bodySemibold, fontSize: 14, fontVariant: ['tabular-nums'] },
  energy: { gap: 6 },
  energyHead: { flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between' },
  energyLabel: { fontFamily: fonts.bodySemibold, fontSize: 14 },
  stack: {
    flexDirection: 'row',
    height: 12,
    borderRadius: radii.pill,
    overflow: 'hidden',
    backgroundColor: colors.track,
  },
  section: { marginTop: spacing.sm },
  weight: { gap: spacing.sm },
  weightName: { flex: 1, fontFamily: fonts.bodySemibold, fontSize: 15 },
  day: { gap: spacing.sm, padding: spacing.md },
  dayHead: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  dayTitle: { flex: 1, fontFamily: fonts.bodySemibold, fontSize: 15 },
  dayKcal: { fontFamily: fonts.bodySemibold, fontSize: 14, fontVariant: ['tabular-nums'] },
  flag: { fontFamily: fonts.bodySemibold, fontSize: 13 },
});
