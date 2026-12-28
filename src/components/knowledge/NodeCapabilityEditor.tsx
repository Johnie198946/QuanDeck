import { useEffect, useRef, useState } from "react";
import {
  createNodeConfiguration, googleMapsSearchUrl, NODE_CAPABILITIES, NODE_CAPABILITY_LABELS,
  NODE_CONFIGURATION_LIMITS, ONSEN_LABELS, type NodeConfiguration,
} from "../../data/inspirationCanvas";
import { SinglePlaceField } from "../../../ui/workbench/SinglePlaceField";
import { mapQuery, type ReadingPlace } from "../../data/maps/readingPlace";
import { fieldLocation } from "../../data/maps/tripWhere";
import { Icon } from "../ui/Icon";

type Parameters = Partial<NodeConfiguration>;
type Budget = NonNullable<NodeConfiguration["budget"]>;

export function NodeCapabilityEditor({ configuration, locationPlace, defaultOutput, save }: {
  configuration?: NodeConfiguration;
  defaultOutput?: string;
  locationPlace?:ReadingPlace;
  save: (patch: Parameters,place?:ReadingPlace) => Promise<boolean>;
}) {
  const [local, setLocal] = useState<Parameters>({});
  const [failed, setFailed] = useState<Parameters>({});
  const sequence = useRef(0);
  const latest = useRef(new Map<string, number>());
  const current = { ...(configuration ?? createNodeConfiguration()), ...local };

  // Retire optimistic values once storage echoes them, preserving newer keystrokes.
  useEffect(() => {
    setLocal(draft => {
      const next = { ...draft };
      let changed = false;
      for (const field of Object.keys(draft) as (keyof NodeConfiguration)[]) {
        if (!latest.current.has(field) && JSON.stringify(configuration?.[field]) === JSON.stringify(draft[field])) {
          delete next[field];
          changed = true;
        }
      }
      return changed ? next : draft;
    });
  }, [configuration]);

  const [draftPlace,setDraftPlace]=useState<ReadingPlace>();
  async function persist(patch: Parameters,place?:ReadingPlace) {
    if ('location' in patch) setDraftPlace(place);
    const keys = Object.keys(patch) as (keyof NodeConfiguration)[];
    const ticket = ++sequence.current;
    for (const key of keys) latest.current.set(key, ticket);
    setLocal(previous => ({ ...previous, ...patch }));
    const success = await save(patch,place);
    const active = keys.filter(key => latest.current.get(key) === ticket);
    if (!active.length) return;
    for (const key of active) latest.current.delete(key);
    setFailed(previous => {
      const next = { ...previous };
      for (const key of active) {
        if (success) delete next[key];
        else Object.assign(next, { [key]: patch[key] });
      }
      return next;
    });
  }

  const hotel = current.capability === "hotel";
  const [currency, setCurrency] = useState<Budget["currency"]>(current.budget?.currency ?? (hotel ? "JPY" : "CNY"));
  const [unit, setUnit] = useState<Budget["unit"]>(current.budget?.unit ?? (hotel ? "night" : "total"));
  const [rawAmount, setRawAmount] = useState<string | null>(null);
  const [budgetError, setBudgetError] = useState("");
  const selected='location' in local?draftPlace:locationPlace&&fieldLocation(locationPlace);
  const place=selected&&selected.label===current.location?selected:undefined;
  const mapUrl = place?mapQuery(place):googleMapsSearchUrl(current.location ?? "");
  const currencyValue = current.budget?.currency ?? currency;
  const unitValue = current.budget?.unit ?? unit;

  function changeAmount(text: string, invalid: boolean) {
    setRawAmount(text);
    if (invalid) {
      setBudgetError("请输入大于或等于零的金额，最多两位小数。");
      return;
    }
    setBudgetError("");
    void persist({ budget: text === "" ? undefined : { amount: Number(text), currency: currencyValue, unit: unitValue } });
  }

  return <section className="qd-node-config" aria-label="节点参数" data-canvas-unsaved={!!(budgetError || Object.keys(failed).length) || undefined}>
    <label>处理方式
      <select aria-label="处理方式" value={current.capability} onChange={event => {
        const capability = event.target.value as NodeConfiguration["capability"];
        if (!current.budget) {
          setCurrency(capability === "hotel" ? "JPY" : "CNY");
          setUnit(capability === "hotel" ? "night" : "total");
        }
        void persist({ capability, ...(capability !== "hotel" && { onsen: undefined }) });
      }}>
        {NODE_CAPABILITIES.map(value => <option key={value} value={value}>{NODE_CAPABILITY_LABELS[value]}</option>)}
      </select>
    </label>
    <details className="qd-node-parameters" open={hotel || undefined} key={hotel ? "hotel" : "general"}>
      <summary>{hotel ? "住宿条件" : "筛选条件"}<Icon name="chevron-down" size={13}/></summary>
      <fieldset className="qd-node-budget"><legend>预算上限</legend>
        <div className="qd-node-budget-row">
          <select aria-label="预算币种" value={currencyValue} onChange={event => {
            const value = event.target.value as Budget["currency"];
            setCurrency(value);
            if (current.budget) void persist({ budget: { ...current.budget, currency: value } });
          }}>
            <option value="JPY">JPY</option><option value="CNY">CNY</option><option value="USD">USD</option>
          </select>
          <input type="number" aria-label="预算金额" min="0" step="0.01" placeholder="不限金额"
            aria-invalid={!!budgetError} value={rawAmount ?? current.budget?.amount ?? ""}
            onChange={event => changeAmount(event.target.value, !event.target.validity.valid)}
            onBlur={() => { if (!budgetError) setRawAmount(null); }}/>
          <select aria-label="预算单位" value={unitValue} onChange={event => {
            const value = event.target.value as Budget["unit"];
            setUnit(value);
            if (current.budget) void persist({ budget: { ...current.budget, unit: value } });
          }}>
            <option value="night">每晚</option><option value="person">每人</option><option value="total">总计</option>
          </select>
        </div>
        {budgetError && <small role="alert">{budgetError}</small>}
      </fieldset>
      <div className="qd-location-field">位置
        <span className="qd-node-location">
          <SinglePlaceField label="位置" value={current.location??""} place={place} placeholder="城市、车站或地址"
            limit={NODE_CONFIGURATION_LIMITS.location} change={(location,point)=>void persist({location},point)}/>
          {mapUrl && <a href={mapUrl} target="_blank" rel="noreferrer" title="在 Google Maps 搜索位置" aria-label="在 Google Maps 搜索位置"><Icon name="external" size={14}/></a>}
        </span>
      </div>
      {hotel && <label>温泉偏好
        <select aria-label="温泉偏好" value={current.onsen ?? "none"} onChange={event => void persist({ onsen: event.target.value as NodeConfiguration["onsen"] })}>
          {Object.entries(ONSEN_LABELS).map(([value, name]) => <option key={value} value={value}>{name}</option>)}
        </select>
      </label>}
      <label>特殊要求
        <textarea aria-label="特殊要求" rows={2} maxLength={NODE_CONFIGURATION_LIMITS.requirements} value={current.requirements ?? ""}
          placeholder={hotel ? "例如：房内有浴室，晚餐可晚到" : "添加这个步骤的限制条件"}
          onChange={event => void persist({ requirements: event.target.value })}/>
      </label>
    </details>
    <label>期望产出
      <textarea aria-label="期望产出" rows={2} maxLength={NODE_CONFIGURATION_LIMITS.output} value={current.output ?? defaultOutput ?? ""} placeholder="这一步应交给下一步什么？"
        onChange={event => void persist({ output: event.target.value })}/>
    </label>
    {Object.keys(failed).length > 0 && <button type="button" className="qd-logic-retry" onClick={() => void persist(failed,draftPlace)}>重试保存节点配置</button>}
  </section>;
}
