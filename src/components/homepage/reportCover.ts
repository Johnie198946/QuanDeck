import {intensity, weekdays, type ReportOverview} from '../../data/reportOverview';
import scenes from '../../assets/work-report-scenes.webp?inline';

// Static, offline cover. Only fixed labels and aggregate numbers go into the
// graph. Do not clone the application's buttons, IDs, titles or source text.
const palette = {day:'#aa5028', week:'#3e7862', month:'#22599c'};
const tones = {success:'#24704d', info:'#22599c', review:'#704897', warning:'#805214', forest:'#3e7862', muted:'#666666'};
const styles = [
  'body{margin:32px auto;color:#1d1d1d;font:15px/1.75 system-ui,sans-serif;overflow-wrap:anywhere}',
  'h1{font-size:24px;letter-spacing:-.02em}h2{font-size:18px;margin:8px 0}article,section{border-color:#e9e8e6}',
  '.spread{display:flex;align-items:center;justify-content:space-between;gap:16px;margin:18px 0 26px;padding:12px 16px 12px 24px;border-radius:16px;background:linear-gradient(105deg,color-mix(in srgb,var(--ink) 8%,white),white);border:1px solid #e9e8e6;break-inside:avoid;print-color-adjust:exact}',
  '.spread .art{width:39%;max-width:310px;aspect-ratio:2;overflow:hidden;mix-blend-mode:multiply;flex:none}.spread img{display:block;width:100%}',
  '.spread strong{display:block;font-size:20px;color:var(--ink)}.spread small{font-size:12px;color:#555}',
  '.spread .key{display:grid;grid-template-columns:repeat(2,auto);gap:4px 16px;font-size:13px}.key i{display:inline-block;width:8px;height:8px;border-radius:50%;margin-right:6px}',
  '.spread .ring{flex:none;width:85px}.spread .plot{display:grid;grid-template-columns:repeat(7,1fr);align-items:end;gap:3px;text-align:center;font-size:11px;width:210px;max-width:100%}',
  '.plot span{border-radius:3px;line-height:19px}.plot span[data-heat="0"]{background:#eef1f5}.plot span[data-heat="1"]{background:#cfdfee}.plot span[data-heat="2"]{background:#91b5d9}.plot span[data-heat="3"]{background:var(--ink);color:white}.plot span[data-heat="later"]{color:#777;outline:1px dashed #d6d9de}',
  '.plot b{display:block;width:14px;border-radius:3px;background:var(--ink);margin:3px auto}.spread .key span{white-space:nowrap}',
  '@media(max-width:760px){.spread{flex-wrap:wrap;padding:16px}.spread .art{width:46%;margin:auto}.spread .plot{margin:auto}}',
  '@media(max-width:485px){body{padding:0 12px}.spread .art{width:95%}.spread .key{gap:3px 9px}.spread .ring{width:62px}}',
  '@media print{body{margin:0}h1,h2,h3{break-after:avoid}article,tr{break-inside:avoid}}',
].join('');

function plot(view: ReportOverview) {
  if (!view.total) return '';
  if (view.period === 'day') {
    const arcs = view.slices.map(item => '<circle cx="50" cy="50" r="42" fill="none" stroke="' + tones[item.color] +
      '" stroke-width="11" pathLength="100" stroke-dasharray="' + item.width + ' 100" stroke-dashoffset="-' + item.offset + '"/>').join('');
    return '<svg class="ring" viewBox="0 0 100 100" aria-hidden="true"><g transform="rotate(-90 50 50)">' + arcs +
      '</g><text x="50" y="57" text-anchor="middle" font-size="23">' + view.total + '</text></svg>' +
      '<div><strong>日报要点</strong><div class="key">' + view.slices.map(item => '<span><i style="background:' + tones[item.color] +
        '"></i>' + item.label + ' ' + item.value + '</span>').join('') + '</div></div>';
  }
  const month = view.period === 'month';
  const data = view.days.map((day, i) => {
    const value = day.future ? '–' : day.count;
    return month ? '<span data-heat="' + (day.future ? 'later' : intensity(day.count)) +
      '" title="' + day.label + '"' + (!i ? ' style="grid-column-start:' + (view.offset + 1) + '"' : '') + '>' + Number(day.date.slice(-2)) + '</span>' :
      '<span>' + value + '<b style="height:' + 52 * day.count / view.max + 'px"></b>周' + weekdays[i] + '</span>';
  }).join('');
  return '<div><strong>推进了 ' + view.total + ' 项任务</strong><small>' + view.projects + ' 个项目 · ' + view.active +
    ' 天有进展' + (month ? '<br>由浅到深为 1、2–4、5 项以上' : '') + '</small></div>' +
    '<div class="plot">' + (month ? weekdays.map(d => '<span>' + d + '</span>').join('') : '') + data + '</div>';
}

export function reportCover(html: string, view: ReportOverview, includeChart: boolean) {
  const chart = includeChart ? plot(view) : '';
  const offset = view.period === 'day' ? 0 : view.period === 'week' ? 1 : 2;
  const art = scenes.startsWith('data:image/webp;base64,') ? '<div class="art"><img alt="" style="transform:translateY(-' +
    offset * 100 / 3 + '%)" src="' + scenes + '"></div>' : '';
  const content = chart || '<strong>' + ['工作日报', '本周交付', '工作月报'][offset] + '</strong>';
  return html.replace('</style>', () => styles + '</style>').replace(/<\/h1>(?:<p>[\d 至截至 ·-]+<\/p>)?/, heading =>
    heading + '<div class="spread" style="--ink:' + palette[view.period] + '">' + content + art + '</div>');
}
