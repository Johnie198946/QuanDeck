import {isPlace, type Claim} from '../../data/reportBrief';
import {factTime, nextCheck, shortEvent, type ReviewProject} from '../../data/reportReview';
import {archivedChoices, shiftLabels, type Shift} from '../../data/reportShifts';
import type {ReportPeriod} from '../../data/workReport';

const labels = {
  step: '建议', milestone: '节点', change: '变化', result: '取舍',
  hotel: '酒店', place: '地点', food: '餐厅', play: '玩乐',
};
function line(claim: Claim) {
  return claim.title + (claim.title === claim.text ? '' : ' · ' + claim.text);
}
function within(project: ReviewProject, claims: Claim[]) {
  return claims.filter(claim => claim.rows[0].project === project.id);
}
export function dailyNextSteps(claims: Claim[]) {
  return claims.filter(item => item.kind === 'step').map(claim =>
    ['建议', claim.rows[0].projectName, line(claim)].filter(Boolean).join(' · ')).join('\n');
}

// Serialize the same admitted items independently of expansion, filtering or scroll position.
// No DOM elements, external assets, native identifiers or source excerpts enter the export.
export function reviewHtml(period: ReportPeriod, projects: ReviewProject[], claims: Claim[], escape: (text: string) => string, shifts: Shift<Claim>[] = []) {
  const week = period === 'week';
  const body = projects.map(project => {
    const own = within(project, claims);
    const projectClaim = own.find(item => item.kind === 'project');
    const nodes = own.filter(item => item.kind === 'milestone').sort((a, b) => factTime(a.rows[0]) - factTime(b.rows[0]));
    const actions = own.filter(item => item.kind === 'step').slice(0, 1);
    const list = week ? [...nodes.slice(0, 3), ...(!shifts.length ? archivedChoices(own) : []), ...actions]
      : period === 'day' ? own.filter(isPlace) : actions;
    if (period === 'day' && !list.length) return '';
    const recent = project.rows[0];
    const progress = period !== 'day' && !nodes.length ? projectClaim?.text || shortEvent(recent) + ' · ' + recent.title : '';
    const check = period !== 'day' && !actions.length && project.checks.length ? nextCheck(project.checks[0]) : '';
    return '<article style="break-inside:avoid;border-top:1px solid #ddd;padding:12px 0"><strong>' + escape(project.name) + '</strong>' +
      (progress ? '<p>' + escape(progress) + '</p>' : '') +
      list.map(item => {
        const label = item.kind === 'milestone' ? item.rows[0].date : labels[item.kind as keyof typeof labels];
        const color = item.tone === 'amber' ? '#805214' : item.tone === 'jade' ? '#24704d' : '#22599c';
        return '<p><b style="color:' + color + '">' + escape(label) + '</b>　' + escape(line(item)) + '</p>';
      }).join('') + (check ? '<p>待核对　' + escape(check) + '</p>' : '') + '</article>';
  }).join('');
  const review = body ? '<section><h2>' + (period === 'day' ? '行程条目' : '项目回顾') + '</h2>' + body + '</section>' : '';
  if (!week || !shifts.length) return review;
  return review + '<section><h2>思路与需求变化</h2>' + shifts.map(({topic, status, before, after, reasons, effects}) => {
    const color = after.tone === 'jade' ? '#24704d' : after.tone === 'amber' ? '#805214' : '#22599c';
    return '<article style="break-inside:avoid"><h3>' + escape(after.rows[0].projectName || '项目') + ' · ' + escape(topic) + '</h3>' +
      '<p><span style="color:#626970">' + escape(before.text) + '</span> → <b style="color:' + color + '">' +
      shiftLabels[status] + ' · ' + escape(after.text) + '</b></p>' +
      (reasons.length ? '<p>考虑因素　' + reasons.map(point => escape(point.text)).join(' · ') + '</p>' : '') +
      (effects.length ? '<p>后续变化　' + escape(effects[0].text) + '</p>' : '') + '</article>';
  }).join('') + '</section>';
}
