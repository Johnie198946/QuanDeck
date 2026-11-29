import {useState} from 'react';
import {
  canvasConditionLabels, formatCanvasCondition, HOTEL_LINK_CONDITIONS,
  type CanvasConditionOperator, type CanvasLinkCondition,
} from '../../data/canvasLinkConditions';
import {Icon} from '../ui/Icon';
import './canvas-link-conditions.css';

type Draft = {field: string; operator: CanvasConditionOperator; value: string; index: number; original: CanvasLinkCondition[]};

function readDraft({field, operator, value}: Draft): CanvasLinkCondition | undefined {
  field = field.trim();
  if (!field) return;
  if (operator === 'isTrue' || operator === 'isFalse') return {field, operator};
  value = value.trim();
  if (!value) return;
  if (operator === 'lte' || operator === 'gte') {
    const n = Number(value);
    return Number.isFinite(n) ? {field, operator, value:n} : undefined;
  }
  return {field, operator, value};
}

export function CanvasLinkConditionsEditor({conditions, hotel, save}: {
  conditions: CanvasLinkCondition[];
  hotel: boolean;
  save: (conditions: CanvasLinkCondition[], original: CanvasLinkCondition[]) => Promise<boolean>;
}) {
  const [draft, setDraft] = useState<Draft>();
  const [busy, setBusy] = useState(false);
  async function apply(next: CanvasLinkCondition[]) {
    if (busy) return;
    setBusy(true);
    try {
      if (await save(next, draft?.original ?? conditions)) setDraft(undefined);
    } finally {
      setBusy(false);
    }
  }
  const candidate = draft && readDraft(draft);
  const hasValue = draft?.operator !== 'isTrue' && draft?.operator !== 'isFalse';
  const numeric = draft?.operator === 'lte' || draft?.operator === 'gte';
  return <section className="qd-link-conditions" aria-label="连线筛选条件">
    <div className="qd-link-conditions-heading">
      <strong><Icon name="sliders" size={15}/>筛选条件</strong>
      {conditions.length > 0 && <small>同时满足 {conditions.length} 项</small>}
    </div>
    {conditions.length > 0 && <ul>{conditions.map((condition, index) => {
      const label = formatCanvasCondition(condition);
      return <li key={index}>
        <button type="button" disabled={busy || !!draft} aria-label={'编辑条件 '+label}
          onClick={() => setDraft({...condition, value:String(condition.value ?? ''), index, original:conditions})}>
          {label}<Icon name="pencil" size={12}/>
        </button>
        <button type="button" disabled={busy || !!draft} aria-label={'删除条件 '+label}
          onClick={() => void apply(conditions.filter((_, i) => i !== index))}><Icon name="close" size={13}/></button>
      </li>;
    })}</ul>}
    {draft ? <form className="qd-link-condition-form" onSubmit={e => {
      e.preventDefault();
      if (!candidate) return;
      void apply(draft.index === conditions.length ? [...conditions, candidate] :
        conditions.map((condition, i) => i === draft.index ? candidate : condition));
    }}>
      <label>字段<input autoFocus required maxLength={120} value={draft.field} placeholder="例如：温泉"
        onChange={e => setDraft({...draft, field:e.target.value})}/></label>
      <label>比较方式<select aria-label="比较方式" value={draft.operator}
        onChange={e => setDraft({...draft, operator:e.target.value as CanvasConditionOperator})}>
        {Object.entries(canvasConditionLabels).map(([id, label]) => <option key={id} value={id}>{label}</option>)}
      </select></label>
      {hasValue && <label>条件值<input required type={numeric ? 'number' : 'text'} step={numeric ? 'any' : undefined}
        value={draft.value} onChange={e => setDraft({...draft, value:e.target.value})}/></label>}
      <div><button type="submit" disabled={busy || !candidate}>保存条件</button>
        <button type="button" disabled={busy} onClick={() => setDraft(undefined)}>取消</button></div>
    </form> : <div className="qd-link-condition-actions">
      <button type="button" disabled={busy} onClick={() => setDraft({index:conditions.length, field:'', operator:'eq', value:'', original:conditions})}>
        <Icon name="plus" size={14}/>添加条件</button>
      {hotel && conditions.length === 0 && <button type="button" className="qd-link-hotel-preset" disabled={busy}
        title="每晚 ≤ ¥2,000、有温泉、含早餐" onClick={() => void apply([...HOTEL_LINK_CONDITIONS])}>套用酒店条件</button>}
    </div>}
  </section>;
}
