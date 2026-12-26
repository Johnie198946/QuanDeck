// Owned by the main process so closing or throttling the renderer cannot stop reminders.
export function createAgendaNotifier({ projectEntries, evaluate, readLedger, writeLedger, enabled, notify, onError,
  now = Date.now, zone = () => Intl.DateTimeFormat().resolvedOptions().timeZone, timer = setTimeout, cancel = clearTimeout }) {
  let notes = [], projects = [], entries = [], projectsReady = false, stopped = false, wake;
  let ledger = readLedger(), holds = 0;
  const visible = new Map();
  function present(alerts, time, silent = false) {
    const notice = notify(alerts, time, silent);
    if (typeof notice?.close !== 'function') return;
    visible.set(notice, alerts);
    notice.once?.('close', () => visible.delete(notice));
  }
  function reconcile(allowed, time, appointments) {
    if (!visible.size) return;
    const current = new Map(appointments.filter(row => !row.done && !row.cancelled && !row.followup).map(row => [row.key,row]));
    for (const [notice, alerts] of [...visible]) {
      const retained = allowed ? alerts.filter(({entry}) => {
        const row = current.get(entry.key);
        return row && row.title === entry.title && row.source === entry.source && row.at === entry.at;
      }) : [];
      if (retained.length === alerts.length) continue;
      visible.delete(notice);
      notice.removeAllListeners?.('click');
      notice.close();
      // A grouped reminder can include other projects. Keep the other entries
      // actionable, without sounding a second alert.
      if (retained.length) present(retained, time, true);
    }
  }
  function check() {
    cancel(wake);
    if (stopped || !projectsReady || holds) return;
    let delay = 60000;
    try {
      const allowed = enabled(), time = now();
      const { alerts, ledger: next, changed, nextAt, entries: appointments = entries } = evaluate(entries, ledger, time, zone());
      // Reconcile against the same merged note / task appointment the user saw.
      reconcile(allowed, time, appointments);
      if (allowed) {
        if (alerts.length) present(alerts, time);
        if (changed) { writeLedger(next); ledger = next; }
        // Recheck if the wall clock, local time zone or notification settings changed.
        delay = Math.min(delay, Math.max(1, nextAt - time));
      } else if (changed) {
        // Deletion still prunes the durable ledger while notifications are
        // disabled. Never mark an undelivered alert as sent.
        const keep = Object.entries(ledger).filter(([key,old]) =>
          Object.hasOwn(next,key) && next[key]?.due === old?.due);
        if (keep.length !== Object.keys(ledger).length) {
          const retained = Object.fromEntries(keep);
          writeLedger(retained);
          ledger = retained;
        }
      }
      // Preference changes, resume and writes all call check(). Only keep
      // the clock-change fallback while there is a reminder to deliver.
      if (!allowed || (nextAt === Infinity && !Object.keys(ledger).length)) return;
    } catch (error) { onError(error); }
    wake = timer(check, delay);
    wake.unref?.();
  }
  return {
    setNotes(values) { notes = values; entries=projectEntries(notes,projects); check(); },
    setProjects(values) { projects = values; entries=projectEntries(notes,projects); projectsReady = true; check(); },
    check,
    // A single deletion updates both the project snapshot and its note lines.
    // Do not alert on an intermediate state even if a timer fires in between.
    hold() {
      holds++;
      cancel(wake);
      let released = false;
      return () => {
        if (released) return;
        released = true;
        if (--holds === 0) check();
      };
    },
    stop() { stopped = true; cancel(wake); },
  };
}

export function reminderMessage(alerts, time) {
  if (alerts.length > 1) {
    const names = alerts.slice(0, 3).map(({ entry }) => entry.title);
    return { title: alerts.length + ' 项日程提醒', body: names.join('、').slice(0, 160) + (alerts.length > 3 ? ' 等' : '') + '。点击查看日程。' };
  }
  const { phase, entry, due = entry.at } = alerts[0];
  const minutes = Math.max(1, Math.ceil((due - time) / 60000));
  const title = phase === 'warning' ? '日程还有 ' + minutes + ' 分钟' : phase === 'due' ? '日程已到时间' : '这项日程还未完成';
  return { title, body: (entry.title + ' · ' + entry.source).slice(0, 180) };
}

/** Incidents, fallback and permission notices can outlive their originating run. */
export function createRunNotices(readProject) {
  const visible = new Map();
  function valid(run) {
    if (!run?.projectId) return !!run;
    const snapshot = readProject(run.projectId);
    return !!snapshot && !snapshot.project.deletedAt && !snapshot.deletedTasks?.[run.taskId] &&
      !(run.workItemId && snapshot.deletedWorkItems?.[run.taskId+'::'+run.workItemId]);
  }
  function refresh(projectId) {
    for (const [notice, run] of visible) {
      if (run.projectId !== projectId || valid(run)) continue;
      visible.delete(notice);
      notice.removeAllListeners('click');
      notice.close();
    }
  }
  function show(notice, run, open) {
    if (!valid(run)) return;
    const {projectId,taskId,workItemId} = run;
    visible.set(notice, {projectId,taskId,workItemId});
    notice.on('click', () => { if (valid(run)) open(); });
    notice.once('close', () => visible.delete(notice));
    notice.show();
  }
  return {refresh, show};
}
