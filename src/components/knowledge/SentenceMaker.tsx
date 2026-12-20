import {InlineAnswers,useWorkspaceAssistant} from '../chat/WorkspaceAssistant';

import { useId, useMemo, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { useSentenceAgent } from './useSentenceAgent';
import { LatticeLoader,ElapsedTime } from '../ui/ai/LatticeLoader';
import { readCardDesign } from '../../data/agentCard';
import { assertCardSize, flipCheck, sentenceFields, sentenceLimit, type SentenceFields } from '../../data/sentenceCards';
import { cardGroups, templates, templateIds, type CardGroup, type TemplateId } from '../../data/sentenceTemplates';
import { DialogCloseButton, ModalDialog } from '../ui/ModalDialog';
import { Icon } from '../ui/Icon';
import { SentenceCard, CardGlyph, patternIcon } from './SentenceCard';
import './sentence-maker.css';

export type CardEdit = (next: SentenceFields | string | undefined) => void | Promise<void>;
export function CardButton({
  open,
  disabled,
  compact = false,
}: {
  open: () => void;
  disabled?: boolean;
  compact?: boolean;
}) {
  return (
    <button
      type="button"
      aria-haspopup="dialog"
      className="qsentence-trigger"
      disabled={disabled}
      aria-label="一句话成卡"
      title="一句话成卡 · 可选中正文再点"
      onMouseDown={(e) => e.preventDefault()}
      onClick={open}
    >
      <CardGlyph />
      <span>{compact ? '成卡' : '一句话成卡'}</span>
    </button>
  );
}

export function SavedSentence({
  fields,
  change,
  disabled,
  hint,
}: {
  fields: SentenceFields;
  change?: CardEdit;
  disabled?: boolean;
  hint?: string;
}) {
  const [editing, set] = useState<SentenceFields>();
  const [pending, wait] = useState(false);
  const [error, warn] = useState('');
  const available = change && !disabled && !pending;
  async function toggle(i: number) {
    if (!available) return;
    warn('');
    wait(true);
    try {
      await change(flipCheck(fields, i));
    } catch (e) {
      warn(e instanceof Error ? e.message : '更新失败，请重试。');
    } finally {
      wait(false);
    }
  }
  return (
    <>
      <SentenceCard
        fields={fields}
        edit={available ? () => set(fields) : undefined}
        toggle={available ? toggle : undefined}
      />
      {error && <span role="alert">{error}</span>}
      {editing && change && (
        <SentenceMaker
          previous={editing}
          close={() => set(undefined)}
          hint={hint}
          update={(value) => {
            if (
              fields !== editing &&
              JSON.stringify(fields) !== JSON.stringify(editing)
            )
              throw Error('这张卡片刚刚变动，请重新打开。');
            if (disabled) throw Error('请稍后再保存。');
            return change(value);
          }}
        />
      )}
    </>
  );
}

type MakerOptions = { reference?:string; initial?:string; autoStart?:boolean; context?:string; paragraph?:string; close: () => void; hint?: string; example?: TemplateId } & (
  | { previous: SentenceFields; update: CardEdit; selection?: never; replaceable?: never; insert?: never }
  | {
      previous?: never;
      update?: never;
      selection?: string;
      replaceable?: boolean;
      insert: (fields: SentenceFields, replace: boolean, dialog?: HTMLDialogElement | null) => void | Promise<void>;
    }
);
const samples: TemplateId[] = ['day', 'measure', 'accept', 'todo'];
function Gallery({ id, manual, pick }: { id: TemplateId; manual?: TemplateId; pick: (value?: TemplateId) => void }) {
  const [group, go] = useState<CardGroup>(templates[id].group);
  return (
    <div className="qsentence-gallery">
      <div data-segment-control="" className="qsentence-groups" aria-label="版式分组" role="group">
        {(Object.keys(cardGroups) as CardGroup[]).map((key) => (
          <button key={key} type="button" aria-pressed={group === key} onClick={() => go(key)}>
            {cardGroups[key]}
          </button>
        ))}
      </div>
      <div className="qsentence-layouts">
        <button type="button" aria-pressed={!manual} onClick={() => pick()}>
          <CardGlyph />
          <span>
            自动匹配<small>随原句变化</small>
          </span>
        </button>
        {templateIds
          .filter((key) => templates[key].group === group)
          .map((key) => {
            const item = templates[key];
            return (
              <button
                key={key}
                type="button"
                className={'qsentence-' + item.tone}
                aria-pressed={key === manual}
                onClick={() => pick(key)}
              >
                <Icon name={patternIcon[key]} size={18} />
                <span>
                  {item.name}
                  <small>{item.hint}</small>
                </span>
              </button>
            );
          })}
      </div>
    </div>
  );
}

export function SentenceMaker(props: MakerOptions) {
  const { previous, selection, close, hint, example = 'measure' } = props;
  const original = previous?.text ?? props.initial ?? selection ?? '';
  const [source, write] = useState(original);
  const [manual, choose] = useState(previous?.template);
  const [sample, show] = useState<TemplateId>(example);
  const [replace, setReplace] = useState(!!selection && !!props.replaceable);
  const [gallery, open] = useState(false),
    [pending, wait] = useState(false),
    [error, warn] = useState(''),
    [removing, remove] = useState(false);
  const panel = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLTextAreaElement>(null);
  const revise=useRef<HTMLTextAreaElement>(null);
  const assistant=useWorkspaceAssistant({id:'card:'+useId(),area:'note',field:revise});
  const [ticks, setTicks] = useState<SentenceFields>();
  const valid = !!source.trim() && source.length <= sentenceLimit;
  const exampleId = manual ?? sample;
  const preview = valid ? source : templates[exampleId].example;
  const local = useMemo(() => sentenceFields(preview, manual, ticks ?? previous), [preview, manual, ticks, previous]);
  const [refer,setRefer]=useState(!!props.reference);
  const agent=useSentenceAgent({previous,source,local,context:refer?props.reference:props.context,autoStart:props.autoStart,warn,onLocalImage:setTicks});
  const {automatic,connected,running,ready}=agent;
  const fields=agent.preview??local;
  const id = local.template,
    pattern = templates[id];
  const dirty = source !== original || !automatic&&(manual !== previous?.template || !!ticks);
  const needsAgent=automatic&&(!ready||!!agent.change.trim());
  const blocked=pending||!!running||assistant.busy;
  const [expanded,expand]=useState(false);
  const mediaType=['stay','food','day','visit','route'].includes(id)||!!fields.media||fields.design?.parts.some(p=>p.kind==='route')||/景点|游玩|路线|住宿|餐饮|酒店|接驳|旅[游行]|餐馆|餐厅/.test(source);
  const partial=fields.media?.requested?.filter(name=>!fields.media?.pictures.some(p=>p.subject===name))||[];
  function switchMode(value:boolean){agent.switchMode(value);open(false);remove(false);expand(false)}
  function submit(){
    if(!valid||blocked||gallery||removing)return;
    if(automatic&&ready&&agent.change.trim()&&assistant.ask(agent.change,source)){
      agent.request('');warn('');return;
    }
    if(needsAgent){if(connected)void agent.run();return}
    void save();
  }
  function type(value: string) {
    write(value);
    warn('');
    remove(false);
    if (!value.trim()) setTicks(undefined);
  }
  function focus() {
    requestAnimationFrame(() => input.current?.focus({ preventScroll: true }));
  }
  function pick(value?: TemplateId) {
    choose(value);
    open(false);
    focus();
  }
  function trySample(key: TemplateId) {
    choose(undefined);
    show(key);
    type(templates[key].example);
    open(false);
    focus();
  }
  async function save(action: 'write' | 'remove' | 'restore' = 'write') {
    if (blocked || (action !== 'remove' && !valid) || (action==='write' && needsAgent)) return;
    wait(true);
    warn('');
    try {
      let next=fields;
      if(action==='write'){
        if(fields.design){
          const design=readCardDesign(fields.design);
          if(!design || design.parts.length!==fields.design.parts.length || design.parts.some((p,i)=>p.rows.length!==fields.design!.parts[i].rows.length))
             throw Error('请补全卡片标题和内容，并检查航班号。');
          next={...fields,design};
        }
        assertCardSize(next);
      }
      if (props.previous)
        await props.update(action === 'write' ? next : action === 'restore' ? source.trim() : undefined);
      else await props.insert(next, replace, panel.current?.closest('dialog'));
      close();
    } catch (e) {
      warn(e instanceof Error ? e.message : '无法保存，请重试。');
      wait(false);
    }
  }
  let body: ReactNode;
  if(agent.interim) body=<SentenceCard fields={agent.interim} preview/>;
  else if (automatic&&!ready) body = !running&&!error&&valid?<div className="qac-empty"><CardGlyph/><strong>按内容设计一张卡</strong><span>可以指定结构，也可以交给 Agent 自由排版。</span></div>:null;
  else if (gallery) body = <Gallery id={id} manual={manual} pick={pick} />;
  else if (source.length > sentenceLimit) body = null;
  else
    body = (
      <SentenceCard
        key={id}
        fields={fields}
        preview
        toggle={valid&&!blocked ? (i) => automatic?agent.set(flipCheck(fields,i)):setTicks(flipCheck(fields, i)) : undefined}
        changeDesign={automatic&&agent.editing&&!blocked?design=>agent.set({...fields,design}):undefined}
      />
    );
  return createPortal(
    <ModalDialog
      className={'qsentence-maker'+(automatic?' qac-maker':'')}
      aria-label={previous ? '编辑卡片' : '一句话成卡'}
      onDismiss={close}
      busy={blocked}
      initialFocus={ready?'.qac-revise textarea':'textarea'}
      onKeyDown={(e) => {
        e.stopPropagation();
        if (e.nativeEvent.isComposing) return;
        if (e.key === 'Escape' && (gallery || removing)) {
          e.preventDefault();
          open(false);
          remove(false);
          focus();
        }
        if ((e.metaKey || e.ctrlKey) && e.key === 'Enter' && !gallery && !removing) {
          e.preventDefault();
          submit();
        }
      }}
    >
      <header>
        <strong>
          <CardGlyph />
          {previous ? '编辑卡片' : '一句话成卡'}
        </strong>
        {connected&&<div className="qsentence-groups" data-segment-control="" role="group" aria-label="成卡方式">
          <button type="button" disabled={blocked} aria-pressed={automatic} onClick={()=>switchMode(true)}>Agent 设计</button>
          <button type="button" disabled={blocked} aria-pressed={!automatic} onClick={()=>switchMode(false)}>本机版式</button>
        </div>}
        <DialogCloseButton label="关闭卡片编辑" onClick={close} disabled={blocked} />
      </header>
      <div ref={panel} className="qsentence-body" onClick={(e) => e.stopPropagation()}>
        {automatic&&ready&&!expanded?
          <button type="button" className="qac-source" disabled={blocked} onClick={()=>{expand(true);focus()}}><Icon name="pencil" size={13}/><span>{source}</span><Icon name="chevron-down" size={13}/></button>
          :<div className="qsentence-input">
          <textarea
            rows={2}
            aria-label="卡片原句"
            value={source}
            ref={input}
            disabled={blocked||automatic&&!connected}
            placeholder={automatic?'想做一张什么卡？试试把两种方案并排比较，最后加一组待办…':'写一句话，比如「' + templates[exampleId].example + '」'}
            onChange={(e) => type(e.target.value)}
          />
          <div>
            {connected&&props.reference&&<button type="button" aria-pressed={refer} className="qac-reference" disabled={blocked} title={refer?'本篇原文和已存卡片将作为参考，点击关闭':'点击使用当前笔记的内容'} onClick={()=>setRefer(!refer)}><Icon name={refer?'check':'plus'} size={13}/>参考本文</button>}
            {props.paragraph&&!source&&<button type="button" disabled={blocked} onClick={()=>type(props.paragraph||'')}>使用当前段落</button>}
            {automatic&&ready&&<button type="button" onClick={()=>expand(false)}>收起原句</button>}
            {original && dirty && !running && (
              <button
                type="button"
                onClick={() => {
                  type(original);
                  choose(previous?.template);
                  setTicks(undefined);
                  focus();
                }}
              >
                <Icon name="undo" size={13} />
                恢复原句
              </button>
            )}
            {!valid && !source && (
              <>
                <span>试一试</span>
                {samples.map((key) => (
                  <button type="button" key={key} onClick={() => trySample(key)}>
                    {templates[key].name}
                  </button>
                ))}
              </>
            )}
            {valid && (
              <span>
                {automatic?(source===selection?'已带入所选文字':props.context?'已带入参考素材':'使用默认 Agent'):source === selection ? '已带入所选文字' : previous ? '修改原句，预览随之更新' : '在本机即时预览'}
              </span>
            )}
            {source.length > sentenceLimit - 150 && (
              <span role="status">
                {source.length} / {sentenceLimit}
              </span>
            )}
          </div>
        </div>}
        {connected&&refer&&props.reference&&!ready&&!running&&<details className="qac-raw"><summary>查看带入的内容</summary><pre>{props.reference}</pre></details>}
        {running&&<div className="qac-running" role="status"><LatticeLoader start={running.start}/><span>{agent.name} · {running.stage==='supplement'?'正在补找 '+running.count+' 处实景图':running.stage==='images'?(running.count?'已读取 '+running.count+' 张候选照片':'正在查找并核对照片'):running.stage==='checking'?'正在检查卡片':running.pictures?'正在查找实景资料':agent.change?'正在按要求修改':'正在设计卡片'}</span><ElapsedTime start={running.start}/></div>}
        <InlineAnswers assistant={assistant}/>
        {automatic&&ready&&connected&&!running&&<div className="qac-revise">
          <textarea ref={revise} rows={1} aria-label="修改要求" placeholder="告诉 Agent 怎么改，比如加一列待确认事项…" maxLength={2400} disabled={blocked} value={agent.change} onChange={e=>{agent.request(e.target.value);warn('')}} />
        </div>}
        {automatic&&ready&&!running&&<div className="qsentence-match qac-controls qac-sticky">
          <span>{agent.name} 生成{fields.design?.modified?' · 已手改':''}</span>
          {agent.undo&&<button type="button" onClick={agent.undo}><Icon name="undo" size={13}/>切换版本</button>}
          {connected&&mediaType&&<button type="button" disabled={!!agent.change.trim()||blocked} onClick={()=>void agent.run(true)}>{fields.media?.pictures.length?'重新配图':'补充配图'}</button>}
          {connected&&!agent.change.trim()&&<button type="button" disabled={blocked} onClick={()=>void agent.run()}>重新设计</button>}
          <button type="button" aria-pressed={agent.editing} onClick={()=>agent.edit(!agent.editing)}><Icon name="pencil" size={13}/>{agent.editing?'完成编辑':'直接编辑'}</button>
        </div>}
        {!automatic&&<div className="qsentence-match">
          <span aria-live="polite">
            {gallery
              ? '选择版式'
              : source.length > sentenceLimit
                ? '缩短原句后可预览'
                : valid
                  ? manual
                    ? '已指定版式'
                    : '自动匹配'
                  : '例句预览'}
            {!gallery && source.length <= sentenceLimit && <b>{pattern.name}</b>}
          </span>
          {connected&&valid&&mediaType&&!gallery&&<button type="button" disabled={blocked} onClick={()=>void agent.run(true)}>{fields.media?.pictures.length?'重新配图':'Agent 配图'}</button>}
          {manual && !gallery && (
            <button type="button" onClick={() => pick()}>
              恢复自动
            </button>
          )}
          <button type="button" disabled={blocked} aria-expanded={gallery} onClick={() => open(!gallery)}>
            <Icon name={gallery ? 'chevron-left' : 'grid'} size={14} />
            {gallery ? '返回预览' : '换版式'}
          </button>
        </div>}
        {error && <small role="alert">{error}</small>}
        {automatic&&agent.raw&&<details className="qac-raw"><summary>查看本轮原始回复</summary><pre>{agent.raw}</pre></details>}
        {!running&&agent.preview&&valid&&!!partial.length&&<small>暂缺实景图 · {partial.join('、')}</small>}
        {body}
        {!automatic&&!gallery && !source && (
          <button
            type="button"
            className="qsentence-try"
            onClick={() => {
              type(templates[exampleId].example);
              focus();
            }}
          >
            使用这条例句 <Icon name="arrow-right" size={13} />
          </button>
        )}
        {hint && <small>{hint}</small>}
        {source.length > sentenceLimit && <small role="alert">原句过长，请缩短到 {sentenceLimit} 字以内。</small>}
      </div>
      <footer>
        {running?<><span className="qac-stopping">{agent.interim?'文字已生成，配图完成后可一起编辑':'生成后可预览，确认再写入'}</span><button type="button" className={agent.interim?'':'qsentence-submit'} onClick={()=>agent.stop()}>停止生成</button>{agent.interim&&<button type="button" className="qsentence-submit" onClick={agent.useDraft}>使用当前预览</button>}</>:removing ? (
          <>
            <span>移除整张卡片？</span>
            <button type="button" onClick={() => remove(false)}>
              取消
            </button>
            <button type="button" className="qsentence-danger" disabled={pending} onClick={() => void save('remove')}>
              确认移除
            </button>
          </>
        ) : (
          <>
            {previous ? (
              <>
                <button type="button" title="移除卡片" aria-label="移除卡片" onClick={() => remove(true)}>
                  <Icon name="trash" size={15} />
                </button>
                <button type="button" disabled={!valid || pending} onClick={() => void save('restore')}>
                  转回文字
                </button>
              </>
            ) : selection && props.replaceable ? (
              <div data-segment-control="" className="qsentence-groups" role="group" aria-label="插入方式">
                <button type="button" aria-pressed={replace} onClick={() => setReplace(true)}>
                  替换选段
                </button>
                <button type="button" aria-pressed={!replace} onClick={() => setReplace(false)}>
                  保留原文
                </button>
              </div>
            ) : (
              <span className="qac-stopping">{selection ? '将保留所选原文' :props.autoStart?'插入后创建笔记':''}</span>
            )}
            <button type="button" onClick={close} disabled={pending}>
              取消
            </button>
            <button
              type="button"
              className="qsentence-submit"
              disabled={!valid || blocked || gallery || (needsAgent&&!connected)}
              onClick={submit}
              aria-keyshortcuts="Control+Enter Meta+Enter"
            >
              {needsAgent?ready?'按要求修改':error?'重新生成':'生成卡片':previous ? '保存修改' : replace ? '替换为卡片' : '插入卡片'}
              <Icon name="arrow-right" size={15} />
            </button>
          </>
        )}
      </footer>
    </ModalDialog>,
    document.body,
  );
}
