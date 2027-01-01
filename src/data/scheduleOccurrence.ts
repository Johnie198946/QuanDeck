import { carriedScheduleAt, type AgendaEntry } from './agendaSchedule';
import { dateInZone, dayBounds } from './timeline';

/** The millisecond before local midnight belongs to the calendar day the author named. */
export function scheduleDate(entry: Pick<AgendaEntry,'at'|'dayEnd'>, zone: string) {
  return dateInZone(entry.dayEnd ? entry.at - 1 : entry.at,zone);
}

/** Default navigation shows a pending past deadline on today; historical labels retain its day. */
export function showsOriginalDayEnd(entry: AgendaEntry, at: number, today: string, zone: string) {
  if (!entry.dayEnd || at !== entry.at) return false;
  const named = scheduleDate(entry,zone);
  return named !== dateInZone(at,zone) && (entry.done || named >= today);
}

/** Keep the original due date visible in history. Overdue entries also appear on today or the day of completion. */
export function scheduleOccurrence(entry: AgendaEntry, date: string, today: string, zone: string) {
  return occurrenceWithin(entry, date, today, zone, dayBounds(date, zone));
}

function occurrenceWithin(entry: AgendaEntry, date: string, today: string, zone: string, [start, end]: [number, number]) {
  if (entry.dayEnd && entry.at === end) return {entry, at:end, until:undefined, dayEnd:true as const};
  const fromPreviousDay = entry.dayEnd && entry.at === start;
  const hasDuration = entry.end !== undefined && entry.end > entry.at;
  const overlaps = !fromPreviousDay && entry.at < end && (hasDuration ? entry.end! > start : entry.at >= start);
  // Keep the original booking in history. On a different completion day show the real
  // instant it was closed, whether it was completed early or late.
  if (!overlaps && entry.done && entry.completedAt) {
    const finished = Date.parse(entry.completedAt);
    if (finished >= start && finished < end) return {entry, at:finished, until:undefined};
  }
  // An immediate dispatch is visible on the day it was created even when its explicit deadline is tomorrow.
  if (!overlaps && entry.createdAt !== undefined && entry.createdAt >= start && entry.createdAt < end && entry.at >= end)
    return {entry, at:entry.createdAt, until:undefined, created:true as const};
  const creationOnly = entry.timing === 'immediate' && entry.remindAt === undefined;
  const carry = !creationOnly && !entry.followup && !overlaps && (entry.at < start || fromPreviousDay) && !entry.done && !entry.cancelled && date === today;
  if (!overlaps && !carry) return;
  const at = carry ? carriedScheduleAt(entry.at, date, zone) : Math.max(start, entry.at);
  const until = hasDuration && carry ? at + entry.end! - entry.at : entry.end;
  return {entry, at, until};
}

/** The week strip only needs the first match. Keep its rules identical to the list. */
export function hasOccurrence(entries: AgendaEntry[], date: string, today: string, zone: string) {
  if (!entries.length) return false;
  const bounds = dayBounds(date, zone);
  return entries.some(entry => occurrenceWithin(entry, date, today, zone, bounds));
}

export function occurrences(entries: AgendaEntry[], date: string, today: string, zone: string) {
  const rows = [];
  if (entries.length) {
    const bounds = dayBounds(date, zone);
    for (const entry of entries) {
      const row = occurrenceWithin(entry, date, today, zone, bounds);
      if (row) rows.push(row);
    }
  }
  return rows.sort((a,b) => Number(a.entry.done) - Number(b.entry.done) || a.at - b.at || a.entry.key.localeCompare(b.entry.key));
}
