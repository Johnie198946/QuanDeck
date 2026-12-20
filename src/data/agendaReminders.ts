import { combineNoteAppointments, type AgendaEntry } from './agendaSchedule';
import { dateInZone, instant, nextDate } from './timeline';

type Phase = 'warning' | 'due' | 'overdue';
export type AgendaAlert = { entry: AgendaEntry; phase: Phase; due: number };
export type ReminderLedger = Record<string, { due: number; sent: number }>;

function reminderTime(entry: AgendaEntry) {
  return entry.remindAt ?? (entry.taskUpdate ? entry.end ?? entry.at : entry.at);
}

/** Evaluate the latest applicable slot for each item. After sleep/restart, deliver one catch-up
 * per item, even if several slots elapsed. Ledger entries survive relaunch and are bounded by
 * unfinished schedule items. A changed original deadline starts a fresh reminder sequence. */
export function agendaReminders(entries: AgendaEntry[], previous: ReminderLedger, now: number, zone: string) {
  entries = combineNoteAppointments(entries);
  const ledger: ReminderLedger = Object.create(null);
  const alerts: AgendaAlert[] = [];
  let nextAt = Infinity;
  if (!entries.some(entry => !entry.done && !entry.cancelled)) return { entries, ledger, alerts, changed: Object.keys(previous).length > 0, nextAt };
  const today = dateInZone(now, zone);
  // Compute the surrounding wall-clock slots once for every item, including on short/long days.
  const slots = [nextDate(today, -1), today, nextDate(today)].flatMap(day =>
    ['08:00', '18:00'].map(time => Date.parse(instant(time, day, zone))));
  const notes = new Map(entries.filter(entry => 'noteId' in entry).map(entry => [entry.key, entry]));
  for (const entry of entries) {
    if (entry.done || entry.cancelled || entry.followup || (entry.timing === 'immediate' && entry.remindAt === undefined)) continue;
    const due = reminderTime(entry);
    // The note and its dispatched task share a reminder only while both use the same deadline.
    const original = entry.reminderSourceKey && notes.get(entry.reminderSourceKey);
    const sameTime = original && reminderTime(original) === due;
    if (sameTime && !original.done && !original.cancelled) continue;
    const key = sameTime ? original.key : entry.key;

    const warning = due - 3600000;
    let latest = warning;
    let phase: Phase = 'warning';
    if (now >= due) {
      latest = due;
      phase = 'due';
      for (const slot of slots) {
        if (slot <= due) continue;
        if (slot > now) { nextAt = Math.min(nextAt, slot); break; }
        latest = slot;
        phase = 'overdue';
      }
    } else nextAt = Math.min(nextAt, now < warning ? warning : due);
    const last = ledger[key] ?? previous[key] ?? (entry.reminderSourceKey ? previous[entry.reminderSourceKey] : undefined);
    if (last?.due === due) ledger[key] = last;
    if (latest <= now && (!ledger[key] || ledger[key].sent < latest)) {
      ledger[key] = {due, sent:latest};
      alerts.push({entry, phase, due});
    }
  }
  // Compare by key; reordering the user's list doesn't require a database write.
  const changed = alerts.length > 0 || Object.keys(previous).length !== Object.keys(ledger).length ||
    Object.keys(ledger).some(key => previous[key]?.due !== ledger[key].due || previous[key]?.sent !== ledger[key].sent);
  return { entries, ledger, alerts, changed, nextAt };
}
