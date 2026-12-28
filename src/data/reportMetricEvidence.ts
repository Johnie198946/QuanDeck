// A number occurring somewhere in the citations does not establish what it
// measures. Bind each quantity to the nearby qualifier, separately per source.
type Source = {task: number; title: string; detail: string};
type Role = 'target' | 'forecast' | 'baseline' | 'actual' | 'pending' | 'unknown';
type Quantity = {value: string; unit: string; role: Role; task: number};
const normalize = (text: string) => text.normalize('NFKC').replace(/\s/g, '').replace(/(\d),(?=\d{3}(?:\D|$))/g, '$1');
const quantities = /(?:(?<!\d)[+\-−])?\d+(?:\.\d+)?(?:万美元|万日元|万元|美元|港币|日元|元|人民币|小时|分钟|毫秒|秒|天|周|个百分点|百分点|%|万次|次|万件|件|份|单|条|人|倍|ms|kg|km)?/gi;
const cue = /(?:尚未|没有|未曾|不曾|还没|暂无|待|未)(?:实际|完成)?(?:实测|测量|统计|测得|验证|采集|达标|达到|实现|确认|数据)|目标|预算|上限|下限|计划|拟将|打算|希望|力争|争取|预期|预计|预估|预测|估计|估算|基线|基准|原值|原先|此前|上期|历史值|实测|实际|测得|测量结果|最新值|现值|录得|观测到|统计结果|已(?:经)?(?:达到|降至|降到|升至|增至|提升到|实现|达成)|达标|target|forecast|baseline|actual|measured/gi;

function qualifier(text: string): Role {
  let role: Role = 'unknown';
  for (const match of text.matchAll(cue)) {
    const word = match[0];
    if (/未|没有|不曾|还没|暂无|待/.test(word)) role = 'pending';
    else if (/目标|预算|上限|下限|计划|拟将|打算|希望|力争|争取|预期|target/i.test(word)) role = 'target';
    else if (/预计|预估|预测|估计|估算|forecast/i.test(word)) role = 'forecast';
    else if (/基线|基准|原值|原先|此前|上期|历史值|baseline/i.test(word)) role = 'baseline';
    else if (role !== 'pending' && !(role === 'target' && /实际|达标/.test(word))) role = 'actual';
  }
  return role;
}

function extract(text: string, task: number, fallback: Role = 'unknown') {
  const result: Quantity[] = [];
  for (const clause of normalize(text).split(/[,。;!?、\n]/)) {
    let role = fallback, from = 0;
    for (const match of clause.matchAll(quantities)) {
      const prefix = clause.slice(from, match.index);
      const explicit = qualifier(prefix);
      if (explicit !== 'unknown') role = explicit;
      const value = match[0].match(/^[+\-−]?\d+(?:\.\d+)?/)![0];
      from = match.index + match[0].length;
      const suffix = clause.slice(from).match(/^(?:为|是|的|\()?(?:原定)?(?:目标|预算|预估|预计|基线|实测值|实际值)(?=\)|$)/)?.[0];
      result.push({value, unit: match[0].slice(value.length), role: suffix ? qualifier(suffix) : role, task});
    }
  }
  return result;
}

const achievement = /已(?:经)?(?:达标|达成目标|实现目标|达到目标)|目标已(?:经)?(?:实现|达成)|实测达标/;
export function supportsMetrics(title: string, text: string, sources: Source[]) {
  const claims = [...extract(title, 0), ...extract(text, 0, qualifier(normalize(title)))];
  const facts = sources.flatMap(source => [...extract(source.title, source.task),
    ...extract(source.detail, source.task, qualifier(normalize(source.title)))]);
  if (achievement.test(normalize(title + ' ' + text)) &&
      !sources.some(row => achievement.test(normalize(row.detail)))) return false;
  const protectedValues = facts.some(f => f.role !== 'unknown' && f.role !== 'actual');
  if (protectedValues && !facts.some(f => f.role === 'actual') &&
      [title, text].some(s => qualifier(normalize(s)) === 'actual')) return false;
  return claims.every(claim => {
    const same = facts.filter(f => f.value === claim.value);
    // Bare dates and identifiers are checked by the general citation guard.
    if (!same.length && !claim.unit && claim.role === 'unknown') return true;
    const candidates = same.filter(f => f.unit === claim.unit);
    if (!candidates.length) return !claim.unit && !same.some(f => f.unit || f.role !== 'unknown') && claim.role !== 'actual';
    if (claim.role === 'actual') {
      // A coincidental measurement from another task cannot validate a target.
      const conflicts = candidates.filter(f => !['unknown','actual'].includes(f.role));
      return candidates.some(f => f.role === 'actual' && conflicts.every(other => other.task === f.task));
    }
    if (claim.role === 'unknown') return candidates.some(f => f.role === 'unknown' || f.role === 'actual') &&
      !candidates.some(f => !['unknown', 'actual'].includes(f.role));
    return candidates.some(f => f.role === claim.role);
  });
}

// Never colour an isolated target or estimate as a confirmed outcome.
export function qualifyHighlight(text: string, highlight: string) {
  const at = highlight && text.indexOf(highlight);
  if (typeof at !== 'number' || at < 0 || !/\d/.test(highlight)) return;
  const prefix = text.slice(0, at).split(/[，,。；;！？\n]/).at(-1) ?? '';
  const phrase = (prefix + highlight).trim();
  const role = qualifier(normalize(phrase));
  if (role === 'target' || role === 'forecast' || role === 'pending') {
    return {highlight: phrase.length <= 24 ? phrase : '', tone: 'amber' as const};
  }
}
