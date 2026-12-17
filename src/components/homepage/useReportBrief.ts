import {useEffect, useState} from 'react';
import {desktopHost} from '../../integration/desktop';
import {readBrief, type Brief, type BriefScope} from '../../data/reportBrief';

const active = new Map<string, Promise<Brief>>();
const cache = new Map<string, Brief>();
const preference = 'quandeck.report-agent.disabled';
function initiallyEnabled() {
  try { return localStorage.getItem(preference) !== 'true'; }
  catch { return true; }
}
function generate(scope: BriefScope) {
  const pending = active.get(scope.key);
  if (pending) return pending;
  const job = Promise.resolve().then(() => desktopHost()?.generateReportBrief?.(scope.input)).then(value => {
    const brief = readBrief(scope, value);
    if (!brief) throw Error('没有可核对的概述');
    cache.set(scope.key, brief);
    if (cache.size > 12) cache.delete(cache.keys().next().value!);
    return brief;
  }).finally(() => active.delete(scope.key));
  active.set(scope.key, job);
  return job;
}

// Only finalized versions persist prose. Never reuse a response across different evidence or periods.
export function useReportBrief(scope: BriefScope, editing: boolean, frozen: boolean, saved?: Brief) {
  const [enabled, setEnabled] = useState(initiallyEnabled);
  const [attempt, retry] = useState(0);
  const [result, setResult] = useState<{key: string; attempt: number; value?: Brief}>();
  const available = !!desktopHost()?.generateReportBrief && !!scope.rows.length;
  const current = result?.key === scope.key && result.attempt === attempt ? result : undefined;
  const brief = frozen ? (saved?.key === scope.key ? saved : undefined) : enabled ? current?.value ?? cache.get(scope.key) : undefined;
  const loading = available && enabled && !frozen && !current && !brief && !editing;
  useEffect(() => {
    if (!loading) return;
    let visible = true;
    const timer = window.setTimeout(() => {
      void generate(scope).then(value => {
        if (visible) setResult({key: scope.key, attempt, value});
      }, () => {
        if (visible) setResult({key: scope.key, attempt});
      });
    }, 550);
    return () => { visible = false; window.clearTimeout(timer); };
  }, [scope.key, loading, attempt]);
  function toggle() {
    try { localStorage.setItem(preference, String(enabled)); } catch { /* Session preference only. */ }
    setEnabled(!enabled);
    retry(n => n + 1);
  }
  function refresh() {
    cache.delete(scope.key);
    retry(n => n + 1);
  }
  return {brief, enabled, loading, available: available && !frozen, failed: enabled && !!current && !brief, toggle, refresh};
}
export type BriefState = ReturnType<typeof useReportBrief>;
