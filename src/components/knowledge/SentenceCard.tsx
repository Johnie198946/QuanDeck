import {cardPlaceIcon} from '../../data/maps/placeSymbol';
import { useMemo, type ReactNode } from 'react';
import { cardSums, compareValues, progressOf, type SentenceFields } from '../../data/sentenceCards';
import { projectSentence, type Projection } from '../../data/sentenceProjection';
import { isChecklist, templates, type TemplateId } from '../../data/sentenceTemplates';
import { Icon, type IconName } from '../ui/Icon';
import type {CardDesign} from '../../data/agentCard';
import {timeKey} from '../../data/workFields';
import {AgentFace, Carrier,type PartReview} from './AgentCard';
import {WorkChartImage} from './WorkChartImage';
import {WorkArt} from './WorkArt';
import {CardAlbum} from './CardAlbum';
import './sentence-card.css';
import './agent-card.css';

export const patternIcon: Record<TemplateId, IconName> = {
  visit: 'map-pin',
  day: 'calendar',
  ticket: 'airplane',
  stay: 'bed',
  food: 'fork-knife',
  route: 'map',
  cost: 'shopping-bag',
  measure: 'chart',
  options: 'table',
  sample: 'flask',
  voice: 'message',
  claim: 'document',
  verify: 'check-square',
  brief: 'folder',
  milestone: 'merge',
  change: 'refresh',
  digest: 'list-bullets',
  accept: 'chart',
  action: 'check-square',
  support: 'message-question',
  memo: 'bulb',
  schedule: 'calendar',
  todo: 'check-square',
};

export function CardGlyph() {
  return (
    <svg
      className="qsentence-glyph"
      width="19"
      height="19"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.7"
      strokeLinejoin="round"
      strokeLinecap="round"
      aria-hidden
    >
      <path d="m16 17-.4 2a2.2 2.2 0 0 1-2.6 1.8l-9-1.7a2.3 2.3 0 0 1-1.7-2.7l1.1-6.2A2.4 2.4 0 0 1 6 8.4" />
      <g>
        <rect x="6.8" y="4.2" width="14.9" height="12.2" rx="2.7" />
        <path d="M10.4 8.5h7.4m-7.4 3.6h4" />
      </g>
    </svg>
  );
}
export type SentenceReview=PartReview & {controls:ReactNode;applied:boolean};
function CardBody({ data, checks, toggle, review }: { review?: SentenceReview; data: Projection; checks: string; toggle?: (i: number) => void }) {
  const { fields: f, id, steps } = data;
  const comparison = compareValues(data);
  const summary = (content: ReactNode) => <div className="qsentence-caption">{content}</div>;
  const title = (value: string) => <div className="qsentence-title">{value}</div>;
  const meta = (...values: string[]) => values.some(Boolean) && summary(values.filter(Boolean).join('　·　'));
  if (comparison) {
    const { from, to, delta, rate } = comparison;
    const limit = Math.max(Math.abs(from), Math.abs(to), 1e-8);
    return (
      <>
        <div className="qsentence-stat">
          {title(f.title)}
          {meta(f.sample)}
        </div>
        <div className="qsentence-compare">
          {[from, to].map((value, i) => (
            <div className="qsentence-bar" key={i}>
              <span>{i ? '现在' : '原来'}</span>
              <div>
                <i style={{ width: (Math.abs(value) / limit) * 100 + '%' }} />
              </div>
              <strong>
                {value} <span>{f.unit}</span>
              </strong>
            </div>
          ))}
        </div>
        <div className="qsentence-delta">
          {delta}
          {rate && <span>约 {rate}</span>}
        </div>
      </>
    );
  }
  if (isChecklist(id) && steps.length) {
    return (
      <div className="qsentence-tasks">
        {steps.map(({ value }, i) => {
          const done = checks[i] === '1';
          return (
            <button type="button" key={i} disabled={!toggle} aria-pressed={done} onClick={() => toggle?.(i)}>
              <i>{done && <Icon name="check" size={12} />}</i>
              <span>{value}</span>
            </button>
          );
        })}
      </div>
    );
  }
  if (id === 'ticket' && f.from && f.to) {
    return (
      <>
        <div className="qsentence-pass">
          <div>
            <b>{f.depart}</b>
            {f.from}
          </div>
          <div>
            {f.number}
            <span>
              <Icon name="airplane" size={17} />
            </span>
          </div>
          <div>
            <b>{f.arrive}</b>
            {f.to}
          </div>
        </div>
        {meta(f.dateText, f.state)}
      </>
    );
  }
  if ((id === 'day' || id === 'milestone' || id === 'route') && steps.length) {
    return (
      <>
        {id === 'day' && !f.span && f.dateText && title(f.dateText)}
        <div className="qsentence-trail">
          {steps.map(({ label, title: name, value, action }, i) => (
            <div key={i} data-review={review?.key===timeKey(i)?(review.applied?'applied':'pending'):undefined}>
              <span>{label || String(i + 1).padStart(2, '0')}</span>
              <i />
              <strong>{name || value}</strong>
              {!!action && <span>{action}</span>}
              {review?.key===timeKey(i)&&review.controls}
            </div>
          ))}
        </div>
      </>
    );
  }
  if ((id === 'visit' || id === 'stay' || id === 'food' || id === 'schedule') && f.title) {
    return (
      <div className="qsentence-place">
        <span>
          <Icon name={cardPlaceIcon(id,f.title) || patternIcon[id]} size={24} />
        </span>
        <div>
          {title(f.title)}
          {meta(f.dateText, f.endText && '至 ' + f.endText, f.time, f.nights, f.meal, f.action)}
          {f.detail && <div>{f.detail}</div>}
        </div>
      </div>
    );
  }
  if (id === 'voice' && f.quote) {
    return (
      <div className="qsentence-voice">
        <span>“</span>
        <div>
          {f.quote}
          {f.who && summary('—　' + f.who)}
        </div>
      </div>
    );
  }
  if (id === 'sample' && f.value) {
    return (
      <div className="qsentence-sample">
        <b>
          {f.value} <span>{f.unit}</span>
        </b>
        <div>{f.detail}</div>
      </div>
    );
  }
  if (id === 'cost' && steps.length) {
    return (
      <>
        {steps.map((r, i) => (
          <div className="qsentence-price" key={i}>
            <span>{r.label}</span>
            <b>
              {r.unit} {Number(r.value).toLocaleString('zh-CN')}
            </b>
          </div>
        ))}
        {cardSums(data).map((s) => (
          <div className="qsentence-price qsentence-sum" key={s}>
            <span>小计</span>
            <b>{s}</b>
          </div>
        ))}
      </>
    );
  }
  if (id === 'accept' && steps.length) {
    const total = progressOf(data);
    return (
      <>
        {total && (
          <>
            {title('共 ' + total.total + ' ' + total.unit)}
            <div className="qsentence-stack" aria-hidden>
              {steps.map(({ value }, i) => (
                <i key={i} style={{ width: (Number(value) / total.total) * 100 + '%' }} />
              ))}
            </div>
          </>
        )}
        <div className="qsentence-numbers">
          {steps.map((r, i) => (
            <span key={i}>
              <i />
              {r.label} <b>{r.value}</b> {r.unit}
            </span>
          ))}
        </div>
      </>
    );
  }
  if (id === 'change' && f.after) {
    return (
      <>
        <div className="qsentence-change">
          <span>{f.before}</span>
          <Icon name="arrow-right" size={16} />
          <b>{f.after}</b>
        </div>
        {!!steps.length && summary(steps.map((s) => s.value).join('、'))}
      </>
    );
  }
  if (id === 'brief' || (['options', 'support', 'claim', 'digest'].includes(id) && steps.length)) {
    return (
      <>
        {id === 'brief' && (
          <>
            {title(f.title)}
            <div>{f.detail}</div>
          </>
        )}
        <div className={id === 'options' ? 'qsentence-pair' : 'qsentence-rows'}>
          {steps.map((r, i) => (
            <div key={i}>
              {!!r.label && <strong>{r.label}</strong>}
              <span>{r.value}</span>
            </div>
          ))}
        </div>
      </>
    );
  }
  return <div className="qsentence-memo">{f.text}</div>;
}

export function SentenceCard({
  fields,
  edit,
  toggle,
  preview = false,
  changeDesign,
  review,
}: {
  review?:SentenceReview;
  fields: SentenceFields;
  edit?: () => void;
  toggle?: (i: number) => void;
  preview?: boolean;
  changeDesign?:(value:CardDesign)=>void;
}) {
  const { template: id, text, checks, design, media } = fields;
  const view = useMemo(() => projectSentence(text, id), [text, id]);
  const spec = templates[id];
  const label=design ? design.label || '自定义卡片' : spec.name;
  const theme=design ? media?.pictures.length ? 'apricot' : design.parts.some(p=>p.kind==='flight'||p.kind==='matrix')?'blue':'iris' : spec.tone;
  return (
    <section
      className={'qsentence-card qsentence-' + theme+(design?' qac-design':'')}
      data-template={design?'agent':id}
      aria-label={label}
      data-preview={preview || undefined}
    >
      <div className="qsentence-head">
        {design?<CardGlyph/>:id==='ticket'&&view.fields.number?<Carrier number={view.fields.number} airline={view.fields.airline}/>:<Icon name={cardPlaceIcon(id,view.fields.title||'') || patternIcon[id]} size={16} />}
        <strong>{label}</strong>
        {!design&&isChecklist(id) && !!view.steps.length && (
          <span>
            {checks.split('1').length - 1} / {view.steps.length}
          </span>
        )}
        {design&&review?.controls}
        {edit && (
          <button type="button" title="编辑原句或更换版式" aria-label={'编辑' + label + (/卡(?:片)?$/.test(label) ? '' : '卡片')} onClick={edit}>
            <Icon name="pencil" size={13} />
            编辑
          </button>
        )}
      </div>
      <div className="qsentence-face">
        {fields.work?.chart&&design?.parts[0]?.kind==='matrix'&&<WorkChartImage title={design.title} spec={fields.work.chart} cells={[design.parts[0].columns,...design.parts[0].rows]}/>}
        {fields.work?.drawing&&<WorkArt art={fields.work.drawing} name={design?.title||text}/>}
        {media && <CardAlbum media={media} />}
        {design?<AgentFace review={review} card={design} checks={checks} toggle={toggle} change={changeDesign}/>:<CardBody review={review} data={view} checks={checks} toggle={toggle} />}
      </div>
    </section>
  );
}
