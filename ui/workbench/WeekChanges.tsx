import {useState} from 'react';
import {Icon, type IconName} from '../../src/components/ui/Icon';
import {InsightText, type OpenEvidence} from '../../src/components/homepage/ReportClaim';
import type {Claim} from '../../src/data/reportBrief';
import {factTime, type ReviewProject} from '../../src/data/reportReview';
import {archivedChoices, shiftLabels, type Shift} from '../../src/data/reportShifts';
import './week-changes.css';

const icons: Record<Shift['status'], IconName> = {
  decided:'check-circle', suggested:'bulb', pending:'clock', revised:'pencil',
};
const categories: [RegExp, IconName][] = [
  [/航班|飞机|夜航/, 'airplane'], [/列车|火车|赶车|搭车|高铁/, 'train'], [/行李|购物/, 'shopping-bag'],
  [/住宿|酒店|旅馆|入住|住在/, 'bed'], [/地点|景点|游览|距离/, 'map-pin'], [/时间|工期|期限|早班|截止/, 'clock'],
];
function factorIcon(claim: Claim) {
  return categories.find(([pattern]) => pattern.test(claim.text))?.[1] ??
    (claim.tone === 'amber' ? 'alert' : claim.tone === 'jade' ? 'check-circle' : 'merge');
}

function Switch({label, choices, value, select}: {
  label: string; choices: Map<string, string>; value: string; select: (id: string) => void;
}) {
  if (choices.size === 1) return <span className="q-shift-name">{choices.get(value)}</span>;
  const entries = [...choices];
  const long = entries.length > 3 || entries.some(([, name]) => name.length > 9);
  return <div className="q-shift-selector" data-long={long}>
    {!long && <div role="group" className="qd-header-controls" aria-label={label}>
      {entries.map(([id, name]) => <button key={id} type="button" aria-pressed={id === value}
        onClick={() => select(id)}>{name}</button>)}
    </div>}
    <div className="qd-header-controls q-shift-compact">
      <select aria-label={label} value={value} onChange={event => select(event.target.value)}>
        {entries.map(([id, name]) => <option key={id} value={id}>{name}</option>)}
      </select>
    </div>
  </div>;
}

function Diagram({shift, open}: {shift: Shift<Claim>; open: OpenEvidence}) {
  const {before, after, status, reasons, effects:[impact]} = shift;
  const suggested = status === 'suggested' && after.rows[0].progressSource === 'agent';
  const rows = [...new Set([before, ...reasons, after, ...shift.effects].flatMap(p => p.rows))].sort((a,b) => factTime(a) - factTime(b));
  return <div className="q-shift-body" role="group" aria-label={shift.topic} aria-live="polite">
    <div className="q-shift-graph" data-tone={after.tone} data-count={reasons.length}>
      <button type="button" className="q-shift-before" onClick={event => open(before.rows, event.currentTarget, before)}>
        <small><Icon name="undo" size={14}/>原先考虑</small><strong>{before.text}</strong>
      </button>
      <div className="q-shift-spine">
        <span className="q-shift-axis" aria-hidden="true"><i/><i/></span>
        {reasons.length === 0 && <span className="q-shift-pivot" aria-hidden="true">
          <Icon name={status === 'decided' ? 'user' : 'arrow-right'} size={17}/>
        </span>}
        {reasons.map((reason, index) =>
          <div key={index} className="q-shift-branch" data-tone={reason.tone} data-branch={index}>
            <button type="button" onClick={event => open(reason.rows, event.currentTarget, reason)}
              aria-label={'考虑因素，' + reason.text + '，查看原文'}>
              <Icon name={factorIcon(reason)} size={15}/><span>{reason.text}</span><Icon name="chevron-right" size={12}/>
            </button>
          </div>)}
      </div>
      <button type="button" className="q-review-result" onClick={event => open(after.rows, event.currentTarget, after)}>
        <small><Icon name={suggested ? 'ask-ai' : icons[status]} size={15}/>{suggested ? 'Agent 建议' : shiftLabels[status]}</small>
        <strong>{after.text}</strong>
      </button>
    </div>
    <div className="q-shift-foot">
      {impact && <button type="button" className="q-shift-effect" data-tone={impact.tone}
        onClick={event => open(impact.rows, event.currentTarget, impact)}>
        <small><Icon name={impact.tone === 'amber' ? 'clock' : 'arrow-right'} size={14}/>{impact.tone === 'amber' ? '待核对' : '后续变化'}</small>
        <span>{impact.text}</span></button>}
      <button type="button" className="q-shift-source" onClick={event => open(rows, event.currentTarget)}>
        查看原文<Icon name="chevron-right" size={13}/>
      </button>
    </div>
  </div>;
}

export function WeekChanges({projects, shifts, claims, open}: {
  projects: ReviewProject[]; shifts: Shift<Claim>[]; claims: Claim[]; open: OpenEvidence;
}) {
  const [selection, select] = useState({project:'', topic:''});
  if (!shifts.length) {
    // Older finalized reports stored unpaired observations. Keep the text without inferring new relationships.
    const history = projects.flatMap(project => {
      const items = archivedChoices(claims.filter(claim => claim.rows[0].project === project.id));
      return items.length ? [{project, items}] : [];
    });
    return history.length ? <section className="q-review-changes" aria-label="思路与需求变化">
      <div className="q-review-heading"><h3><Icon name="merge" size={17}/>思路与需求变化</h3></div>
      {history.map(({project, items}) => <div className="q-shift-archive" key={project.id}>
        <h4>{project.name}</h4>
        {items.map((claim, i) => <button type="button" key={i} onClick={event => open(claim.rows, event.currentTarget, claim)}>
          <b>{claim.title}</b><span><InsightText claim={claim}/></span><Icon name="chevron-right" size={13}/>
        </button>)}
      </div>)}
    </section> : null;
  }
  const names = new Map(shifts.map(shift => {
    const row = shift.after.rows[0];
    return [row.project!, row.projectName || '项目'];
  }));
  const project = names.has(selection.project) ? selection.project : shifts[0].after.rows[0].project!;
  const options = shifts.filter(shift => shift.after.rows[0].project === project);
  const selected = options.find(shift => shift.topic === selection.topic) ?? options[0];
  return <section className="q-review-changes" aria-label="思路与需求变化">
    <div className="q-review-fish">
      <div className="q-review-heading">
        <h3><Icon name="merge" size={17}/>思路与需求变化</h3>
        <Switch label="切换项目" choices={names} value={project} select={id => select({project:id, topic:''})}/>
        <Switch label="切换议题" choices={new Map(options.map(shift => [shift.topic, shift.topic]))}
          value={selected.topic} select={topic => select({project, topic})}/>
      </div>
      <Diagram shift={selected} open={open}/>
    </div>
  </section>;
}
