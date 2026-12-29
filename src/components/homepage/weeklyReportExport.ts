import {recordExcerpt} from '../../data/reportRecords';
import type { ReportFact } from '../../data/workReport';
import { weeklyFactLabels, type WeeklyCard, type WeeklyFact, type WeeklyReport } from '../../data/weeklyWorkReport';

type Text = { summary: string; decisions: string; next: string };
type Options = { names: boolean; behavior: boolean; excerpts: boolean };

const special: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
function escape(value: string) { return value.replace(/[&<>"']/g, character => special[character]); }

const isDelivery = (row: ReportFact) => !row.manual && !row.discarded && ['done', 'submission', 'accepted'].includes(row.kind);
const isWeekly = (row: ReportFact): row is WeeklyFact => 'weeklyKind' in row;

function deliveryTotals(card: WeeklyCard | undefined, rows: ReportFact[]) {
  const totals = card?.labels?.map((label, index) => [label, card.series.reduce((sum, series) => sum + (series.values[index] ?? 0), 0)] as const) ?? [
    ['完成任务', new Set(rows.filter(row => row.kind === 'done' && row.task && row.project).map(row => JSON.stringify([row.project, row.task]))).size],
    ['提交成果', new Set(rows.filter(row => row.kind === 'submission' && row.delivery).map(row => JSON.stringify([row.project, row.delivery]))).size],
    ['验收通过', new Set(rows.filter(row => row.kind === 'accepted' && row.delivery).map(row => JSON.stringify([row.project, row.delivery]))).size],
  ] as const;
  const visible = totals.filter(([, count]) => count > 0);
  return visible.length ? '<section><h2>本周交付</h2><dl>' +
    visible.map(([label, count]) => '<div><dt>' + label + '</dt><dd>' + count + ' 项</dd></div>').join('') + '</dl></section>' : '';
}

function seriesTable(card: WeeklyCard, names: boolean) {
  if (!card.labels?.length || !card.series.length || (!names && !['continuity', 'taskFlow'].includes(card.kind))) return '';
  const labels = card.labels;
  const max = Math.max(1, ...card.series.flatMap(series => series.values.filter(Number.isFinite)));
  return '<table><caption>图表数据</caption><thead><tr><th scope="col">分组</th>' +
    labels.map(label => '<th scope="col">' + escape(label) + '</th>').join('') +
    '</tr></thead><tbody>' + card.series.map((series, index) => {
      const rowLabel = names || card.kind === 'taskFlow' ? series.label : '项目 ' + (index + 1);
      return '<tr><th scope="row">' + escape(rowLabel) + '</th>' + labels.map((_, column) => {
        const value = series.values[column];
        return Number.isFinite(value)
          ? '<td><meter min="0" max="' + max + '" value="' + value + '" aria-hidden="true"></meter> ' + value + '</td>'
          : '<td></td>';
      }).join('') + '</tr>';
    }).join('') + '</tbody></table>';
}

function evidenceList(rows: ReportFact[], excerpts: boolean) {
  const unique = [...new Map(rows.filter(row => !row.privateMemo).map(row => [row.id, row])).values()];
  if (!unique.length) return '';
  return '<ul>' + unique.map(row => {
    const changes = isWeekly(row) && excerpts
      ? [row.before && '修改前：' + row.before, row.after && '修改后：' + row.after].filter(Boolean).join('\n') : '';
    const label = isWeekly(row) ? weeklyFactLabels[row.weeklyKind] : undefined;
    const details = excerpts ? [recordExcerpt(row), changes].filter(Boolean).join('\n') : '';
    return '<li><strong>' + escape(row.title) + '</strong><small>' +
      escape([row.date, row.projectName, label].filter(Boolean).join(' · ')) + '</small>' +
      (details ? '<p>' + escape(details) + '</p>' : '') + '</li>';
  }).join('') + '</ul>';
}

export function weeklyReportHtml(range: string, through: string, end: string, text: Text, report: WeeklyReport, rows: ReportFact[], options: Options, review = '') {
  rows = rows.filter(row => !row.privateMemo);
  const delivery = report.cards.find(card => card.kind === 'delivery');
  const legacyDelivery = rows.filter(row => !isWeekly(row) && isDelivery(row));
  const selected = report.cards.filter(card => card.kind === 'delivery' ? options.names : options.behavior);
  const body = options.names ? [
    ['汇报摘要', text.summary], ['我的判断', text.decisions], ['下一步与待拍板', text.next],
  ].filter(([, value]) => value.trim()).map(([label, value]) => '<section><h2>' + label + '</h2><p>' + escape(value) + '</p></section>').join('') : '';
  const includeEvidence = options.names && options.excerpts;
  const charts = selected.map(card => {
    const table = seriesTable(card, options.names);
    if (!options.names && !table) return '';
    return '<section><h2>' + escape(card.title) + '</h2>' +
      (options.names ? '<p>' + escape(card.conclusion) + '</p>' : '') + table +
      (options.names && !includeEvidence ? evidenceList(card.evidence, false) : '') + '</section>';
  }).join('');
  // The same update may also be part of a chart. Write it once, including
  // unassigned appointments, without requiring the behavior analysis.
  const sources = includeEvidence ? '<section><h2>证据摘录</h2>' + evidenceList(rows.filter(isWeekly),true) + '</section>' : '';
  const legacy = options.names ? evidenceList(rows.filter(row => !isWeekly(row) && (options.behavior || isDelivery(row))), options.excerpts) : '';
  const next = options.names && options.behavior && report.recommendations.length
    ? '<section><h2>下周工作方向</h2><ul>' + report.recommendations.map(item => '<li><strong>' +
      escape(item.label + ' · ' + item.title) + '</strong><p>' + escape(item.reason) + '</p></li>').join('') + '</ul></section>' : '';
  return '<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width">' +
    '<title>周报 ' + escape(range) + '</title><style>body{color:#171717;margin:40px auto;padding:0 20px;max-width:880px;font:16px/1.6 system-ui}' +
    'p,li{white-space:pre-wrap;overflow-wrap:anywhere}section{border-top:1px solid #ddd;margin-block:1.5rem;padding-top:.75rem}' +
    'dl{display:flex;flex-wrap:wrap;gap:1.5rem}dd{margin:0;font-weight:bold}small{display:block;color:#555}' +
    'table{border-collapse:collapse;width:100%;font-size:14px}th,td{border-bottom:1px solid #e1e1e1;text-align:left;padding:5px}' +
    'caption{text-align:left;color:#555}meter{max-inline-size:70px;width:65%}li{margin-bottom:.8rem}</style></head>' +
    '<body><h1>周报</h1><p>' + escape(range) + (through < end ? ' · 截至 ' + escape(through) : '') + '</p>' +
    body + (options.names && options.behavior ? review : '') + deliveryTotals(delivery, legacyDelivery) + charts + (legacy ? '<section><h2>原定稿记录</h2>' + legacy + '</section>' : '') + next + sources + '</body></html>';
}
