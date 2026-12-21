import {useDeferredValue,useLayoutEffect,useRef,useState} from 'react';
import {canFileReport,fileWorkReport} from '../../src/data/workDocument';
import {noteDueLabel,type NoteTodo} from '../../src/data/noteTodos';
import {ConfirmDialog} from '../../src/components/ui/ConfirmDialog';
import {redactRuntimeText} from '../../src/data/runtimePresentation';
import {NoteExcerpt} from '../../src/components/knowledge/NoteExcerpt';
import {HtmlPreview} from '../../src/components/runtime/HtmlPreview';
import {DialogCloseButton,ModalDialog} from '../../src/components/ui/ModalDialog';
import {Icon} from '../../src/components/ui/Icon';
import {saveProjectDocument} from '../../src/integration/projectDocuments';
import type {ProjectCollectionItem} from '../../src/data/projections/projectSpaceCollection';
import './work-web-report.css';

const printStyle=`
  *{box-sizing:border-box}
  body{margin:0;background:#fff;color:#25211e;font:16px/1.8 system-ui,"PingFang SC","Microsoft Yahei",sans-serif;overflow-wrap:anywhere}
  main{margin:auto;max-width:920px;padding:clamp(18px,5vw,56px)}
  main{--cover:#fbf4e8;--accent:#984421;--line:#da885a}
  main.bay{--cover:#e9f4fb;--accent:#215a80;--line:#5a9bc8}
  main.pine{--cover:#eaf4ea;--accent:#276050;--line:#579675}
  header{padding:clamp(20px,5vw,44px);background:var(--cover);border-radius:20px}
  nav{margin-top:24px;padding-top:16px;border-top:1px solid color-mix(in srgb,var(--accent) 20%,transparent);display:grid;gap:6px}
  a{color:var(--accent);text-decoration:none;font-size:14px}a:hover{text-decoration:underline}
  nav a{display:flex;gap:14px;align-items:baseline;font-weight:550} nav small{font-variant-numeric:tabular-nums}
  section>a{display:inline-block;margin-top:8px;font-size:13px}
  @media print{section>a{display:none}}
  header small,section>small{color:var(--accent);font-weight:650;letter-spacing:.06em}
  h1,h2,h3,h4,h5,h6{line-height:1.4;break-after:avoid;margin:1em 0 .5em}
  h1{font-size:clamp(26px,5vw,42px);margin:10px 0 0;letter-spacing:-.04em}
  header p{white-space:pre-wrap;margin:16px 0 0}
  section{padding:32px 0 16px;border-bottom:1px solid #e6e2dc}
  section>h2{font-size:clamp(21px,4vw,30px);margin:6px 0 18px}
  section>h2:after{content:'';display:block;width:32px;border-top:3px solid var(--line);margin-top:10px}
  .qn-note-excerpt :is(h1,h2,h3){font-size:1.16em;margin-top:22px;letter-spacing:normal}
  .qn-note-excerpt :is(p,ul,ol){margin:.65em 0}
  ul,ol{padding-left:1.45em}li::marker{color:var(--accent)}
  pre,blockquote{padding:12px 16px;background:#f7f7f6;white-space:pre-wrap;margin:1em 0}
  .qn-excerpt-table{overflow:auto}table{border-collapse:collapse;font-size:.93em;width:100%}
  th,td{padding:9px 12px;border:1px solid #e4e0dc;text-align:left;min-width:76px}th{background:var(--cover)}
  tr,blockquote{break-inside:avoid}footer{color:#746c63;font-size:13px;padding-top:18px}
  @media print{main{padding:0}header{print-color-adjust:exact}.qn-excerpt-table{overflow:visible}th,td{min-width:0}}
`;

type Props={name:string;projectId:string;noteId:string;todos:NoteTodo[];prepare:()=>Promise<unknown>;items:ProjectCollectionItem[];onClose:()=>void};
type Section={id:string;title:string;body:string;visible:boolean};
const covers={apricot:'杏色',bay:'海蓝',pine:'松绿'};
type Report={title:string;lead:string;sections:Section[];cover:keyof typeof covers};

// Serialize React's read-only Markdown, never the editor or an Agent's HTML.
// Strip link destinations as local paths and project handles are not portable.
function standalone(node:HTMLElement,title:string){
  const page=document.implementation.createHTMLDocument(title);
  page.documentElement.lang='zh-CN';
  page.head.insertAdjacentHTML('afterbegin',`<meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
    <meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'">`);
  const style=page.createElement('style');
  style.textContent=printStyle;
  page.head.append(style);
  page.body.append(...Array.from(node.children,child=>page.importNode(child,true)));
  for(const link of page.querySelectorAll('.qn-note-excerpt a'))link.replaceWith(...link.childNodes);
  return '<!doctype html>'+page.documentElement.outerHTML;
}

export default function WorkWebReport({name,projectId,noteId,todos,prepare,items,onClose}:Props){
  const [target,choose]=useState<NoteTodo>();
  const [busy,saving]=useState(false),[status,notify]=useState(''),[error,fail]=useState('');
  const eligible=todos.filter(todo=>canFileReport(todo,projectId));
  const current=eligible.find(todo=>todo.id===target?.id);
  const [draft,update]=useState<Report>(()=>({title:name,lead:'',cover:'apricot',
    sections:items.map(({id,title,text})=>({id,title,body:redactRuntimeText(text),visible:true}))}));
  const [confirm,ask]=useState(false),[dirty,edit]=useState(false);
  const proof=useDeferredValue(draft);
  const [html,setHtml]=useState('');
  const source=useRef<HTMLDivElement>(null);
  const included=proof.sections.filter(item=>item.visible);
  const ready=draft===proof&&!!draft.title.trim()&&included.length>0&&included.every(s=>s.body.trim()&&s.title.trim())&&!!html;
  useLayoutEffect(()=>{if(source.current)setHtml(standalone(source.current,proof.title));},[proof]);
  function change(changes:Partial<Report>){notify('');fail('');edit(true);update({...draft,...changes});}
  function patch(id:string,value:Partial<Section>){
    change({sections:draft.sections.map(s=>s.id===id?{...s,...value}:s)});
  }
  function move(i:number,delta:number){
    const sections=draft.sections.slice();
    sections.splice(i+delta,0,...sections.splice(i,1));
    change({sections});
  }
  const filename=draft.title.trim().replace(/[\\/:*?"<>|\r\n]/g,'-').slice(0,75).replace(/[\uD800-\uDBFF]$/u,'');
  async function file(){
    if(!target||!current||busy||!ready)return;
    saving(true);fail('');notify('');
    try{
      await prepare();
      const result=await fileWorkReport(noteId,projectId,target,filename+'.html',html);
      notify(result);edit(false);
    }catch(reason){fail(reason instanceof Error?reason.message:'网页保存失败，请重试。');}
    finally{saving(false);}
  }
  return <ModalDialog busy={busy} aria-label="整理成网页" className="qn-web-report" onDismiss={()=>dirty?ask(true):onClose()} initialFocus="input">
    <header><h2>整理成网页</h2>
      <button type="button" className="qr-primary-action" disabled={!ready||busy} onClick={async()=>{
        saving(true);fail('');notify('');
        try {
          const path = await saveProjectDocument({projectId,title:filename,format:'html',text:html});
          if (path) notify('已保存到 '+path);
          edit(false);
        } catch(reason) { fail(reason instanceof Error?reason.message:'网页保存失败，请重试。'); }
        finally { saving(false); }
      }}>导出 HTML</button>
      <DialogCloseButton label="关闭网页预览" disabled={busy} onClick={()=>dirty?ask(true):onClose()}/>
    </header>
    <div className="qn-web-layout">
      <div className="qn-web-edit" inert={busy}>
        <label>网页标题<input value={draft.title} maxLength={140} onChange={e=>change({title:e.target.value})}/></label>
        <label>开场摘要<textarea rows={3} placeholder="写下最重要的结论或需要讨论的问题" value={draft.lead} onChange={e=>change({lead:e.target.value})}/></label>
        <div className="qn-web-colors" role="group" aria-label="网页配色">
          {(Object.keys(covers) as (keyof typeof covers)[]).map(cover=><button type="button" key={cover} data-color={cover}
            aria-pressed={cover===draft.cover} onClick={()=>change({cover})}>{covers[cover]}</button>)}
        </div>
        <h3>正文 · {included.length} 节</h3>
        {draft.sections.map(({id,title,visible,body},i)=><div key={id} className="qn-web-section">
          <div>
            <input type="checkbox" checked={visible} aria-label={'包含 · '+title} onChange={()=>patch(id,{visible:!visible})}/>
            <input value={title} aria-label={'第 '+(i+1)+' 节标题'} onChange={e=>patch(id,{title:e.target.value})}/>
            <button type="button" aria-label={'上移 · '+title} disabled={!i} onClick={()=>move(i,-1)}><Icon name="chevron-down" size={15}/></button>
            <button type="button" aria-label={'下移 · '+title} disabled={i===draft.sections.length-1} onClick={()=>move(i,1)}><Icon name="chevron-down" size={15}/></button>
          </div>
          <details><summary>编辑正文 · {Array.from(body).length.toLocaleString('zh-CN')} 字</summary>
            <textarea aria-label={'正文 · '+title} rows={9} value={body} onChange={e=>patch(id,{body:e.target.value})}/>
          </details>
        </div>)}
        <p>仅导出勾选的正文，保留页内目录。图片和原件不会嵌入。请核对正文中的内部信息，修改仅用于本次导出。</p>
        {!!eligible.length&&<div className="qn-web-save">
          <label>关联已完成的日程
            <select value={current?.id??''} onChange={e=>{
              choose(eligible.find(t=>t.id===e.target.value));notify('');fail('');
            }}>
              <option value="">选择本篇日程（可选）</option>
              {eligible.map(todo=><option key={todo.id} value={todo.id}>{noteDueLabel(todo).time}　{todo.scheduleTitle||todo.text}</option>)}
            </select>
          </label>
          <p>追加 HTML 文件，保留已有结果和附件。</p>
          <button type="button" disabled={busy||!ready||!current||!!status} onClick={()=>void file()}>
            <Icon name="folder" size={15}/>{busy?'正在保存…':'保存到成果库'}
          </button>
        </div>}
        {status&&<p role="status">{status}</p>}
        {error&&<p role="alert">{error}</p>}
        {!ready&&draft===proof&&<p role="status">请填写标题，至少保留一节有标题和正文的内容。</p>}
      </div>
      <div hidden ref={source}>
        <main className={proof.cover}>
          <header id="contents"><small>工作汇报　/　{included.length} 节</small><h1>{proof.title}</h1>{proof.lead&&<p>{proof.lead}</p>}
            {included.length>1&&<nav aria-label="目录">{included.map((item,i)=>
              <a key={item.id} href={'#part-'+(i+1)}><small>{String(i+1).padStart(2,'0')}</small>{item.title}</a>)}</nav>}
          </header>
          {included.map((section,i)=><section id={'part-'+(i+1)} key={section.id}>
            <small>{String(i+1).padStart(2,'0')}　/　{String(included.length).padStart(2,'0')}</small>
            <h2>{section.title}</h2><NoteExcerpt text={section.body}/>
            {included.length>1&&<a href="#contents">返回目录 ↑</a>}
          </section>)}
        </main>
      </div>
      {html&&<HtmlPreview html={html} name="网页预览"/>}
    </div>
    {confirm&&<ConfirmDialog title="放弃尚未保存的修改？" text="任务原文会保留。" confirmLabel="放弃修改" destructive="discard"
      onClose={()=>ask(false)} onConfirm={onClose}/>}
  </ModalDialog>;
}
