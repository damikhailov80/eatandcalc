/**
 * History and stats math (pure): what a member or the family ate per day and how a day compares with the norm.
 * Norms are dated: a day is compared with the norm in effect on it (`normOn`).
 * A member's skipped day (`skippedDays`) counts neither their food nor their norm on that date.
 */
import type { ISODate, Id, Meal, NormRecord, Nutrients, WeightRecord } from './domain';
import { add, dishConsumed, scale, sum, ZERO } from './nutrition';

export type DayStatus = 'ok' | 'over' | 'under';

/** Kcal within ±`tolerance` of the norm = ok; above = over; below = under. */
export const DAY_TOLERANCE = 0.1;

export function dayStatus(eatenKcal: number, normKcal: number, tolerance = DAY_TOLERANCE): DayStatus {
  if (normKcal <= 0) return 'ok';
  const share = eatenKcal / normKcal;
  if (share > 1 + tolerance) return 'over';
  if (share < 1 - tolerance) return 'under';
  return 'ok';
}

type WithSkipped = { id: Id; skippedDays?: readonly ISODate[] };

/** Whether the member's `date` is left out of stats. */
export const isSkipped = (m: Pick<WithSkipped, 'skippedDays'>, date: ISODate) => !!m.skippedDays?.includes(date);

/** `skip` for `eatenByDay`: the members' skipped days. */
export function skippedDaysOf(members: readonly WithSkipped[]): (memberId: Id, date: ISODate) => boolean {
  const byMember = new Map(members.map((m) => [m.id, new Set(m.skippedDays ?? [])]));
  return (memberId, date) => byMember.get(memberId)?.has(date) ?? false;
}

/**
 * What the given members ate together on each day that has anything they ate (by date);
 * consumptions on a member's skipped day (`skip`) don't count.
 */
export function eatenByDay(
  meals: readonly Pick<Meal, 'date' | 'dishes'>[],
  memberIds: ReadonlySet<Id>,
  skip: (memberId: Id, date: ISODate) => boolean = () => false,
): Map<ISODate, Nutrients> {
  const days = new Map<ISODate, Nutrients>();
  for (const meal of meals)
    for (const dish of meal.dishes)
      for (const c of dish.consumptions) {
        if (!memberIds.has(c.memberId) || skip(c.memberId, meal.date)) continue;
        days.set(meal.date, add(days.get(meal.date) ?? ZERO, dishConsumed(dish.nutrients, c.grams)));
      }
  return days;
}

/** Sum of the members' norms (the family's norm). */
export const normOf = (members: readonly { norms: Nutrients }[]) => sum(members.map((m) => m.norms));

/**
 * The norm in effect on `date`: the latest record on or before it; before the first record, the first one.
 * `history` is sorted by date ascending; null without records.
 */
export function normOn(history: readonly NormRecord[], date: ISODate): Nutrients | null {
  let found: Nutrients | null = history[0]?.norms ?? null;
  for (const r of history) {
    if (r.date > date) break;
    found = r.norms;
  }
  return found;
}

type WithNorms = { norms: Nutrients; normHistory?: readonly NormRecord[]; skippedDays?: readonly ISODate[] };

/** A member's norm on `date` (`norms` when there is no history, e.g. an old server). */
export const memberNormOn = (m: WithNorms, date: ISODate) => normOn(m.normHistory ?? [], date) ?? m.norms;

/** Copies of the members with `norms` = the norm in effect on `date`. */
export const withNormsOn = <M extends WithNorms>(members: readonly M[], date: ISODate): M[] =>
  members.map((m) => ({ ...m, norms: memberNormOn(m, date) }));

/**
 * The family's norm on `date`: sum of the members' norms in effect then, without the members whose day is skipped
 * (unless `withSkipped`, e.g. for a reference norm line).
 */
export const familyNormOn = (members: readonly WithNorms[], date: ISODate, withSkipped = false) =>
  sum(members.filter((m) => withSkipped || !isSkipped(m, date)).map((m) => memberNormOn(m, date)));

/** The weight recorded on exactly `date`, or null. */
export const weightOn = (records: readonly WeightRecord[], date: ISODate) =>
  records.find((r) => r.date === date)?.kg ?? null;

/** The latest weight recorded on or before `date` (`records` by date ascending), or null. */
export function lastWeightOn(records: readonly WeightRecord[], date: ISODate): number | null {
  let found: number | null = null;
  for (const r of records) {
    if (r.date > date) break;
    found = r.kg;
  }
  return found;
}

/** Records within `from..to` (inclusive), the latest weight and its change since the first of them. */
export function weightPeriod(records: readonly WeightRecord[], from: ISODate, to: ISODate) {
  const points = records.filter((r) => r.date >= from && r.date <= to);
  const first = points[0];
  const last = points.at(-1);
  return { points, last: last?.kg ?? null, change: first && last ? last.kg - first.kg : 0 };
}

export type PeriodSummary = {
  /** Days with anything eaten. */
  days: number;
  ok: number;
  over: number;
  under: number;
  /** Average per day with data (ZERO without days). */
  average: Nutrients;
  /** Average norm over the same days (ZERO without days). */
  norm: Nutrients;
};

/**
 * Days of `eaten` that pass `include` (e.g. the month without today), averaged and counted by status;
 * each day is compared with its own norm (`normFor`).
 */
export function periodSummary(
  eaten: ReadonlyMap<ISODate, Nutrients>,
  normFor: (date: ISODate) => Nutrients,
  include: (date: ISODate) => boolean = () => true,
): PeriodSummary {
  const list = [...eaten].filter(([date]) => include(date));
  const counts = { ok: 0, over: 0, under: 0 };
  const norms = list.map(([date, n]) => {
    const norm = normFor(date);
    counts[dayStatus(n.kcal, norm.kcal)]++;
    return norm;
  });
  const avg = (all: Nutrients[]) => (all.length ? scale(sum(all), 1 / all.length) : ZERO);
  return { days: list.length, ...counts, average: avg(list.map(([, n]) => n)), norm: avg(norms) };
}

/** Shares of energy from protein, fat and carbs (P×4, F×9, C×4), 0..1 each; all 0 without macros. */
export function energyShares(n: Pick<Nutrients, 'protein' | 'fat' | 'carbs'>) {
  const p = n.protein * 4;
  const f = n.fat * 9;
  const c = n.carbs * 4;
  const total = p + f + c;
  return total > 0 ? { protein: p / total, fat: f / total, carbs: c / total } : { protein: 0, fat: 0, carbs: 0 };
}
