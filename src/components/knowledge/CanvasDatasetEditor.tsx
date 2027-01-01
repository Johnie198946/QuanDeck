import { useMemo, useRef, useState, type ClipboardEvent, type DragEvent } from 'react';
import { applyDatasetSources, datasetLinkInfo, datasetNoteTitle, datasetSourceTitle, datasetUrl, MAX_DATASET_TEXT, structuredSample, type CanvasDataset,
  type CanvasDatasetSource as Source, type DatasetSheet, type DatasetFormat } from '../../data/canvasDataset';
import { type KnowledgeNote } from '../../data/knowledgeNotes';
import { importDatasetFiles, pastedDatasetSource, tableFiles, type SaveDataset } from '../../data/importCanvasDataset';
import { Icon, type IconName } from '../ui/Icon';
import {desktopHost} from '../../integration/desktop';
import { NoteFileCard } from './NoteInlineCards';
import './canvas-dataset.css';

type SourceKind = Source['kind'];
const types: Record<SourceKind, { name:string; icon:IconName }> = {
  structured:{name:'结构化数据',icon:'table'}, text:{name:'文本',icon:'pencil'}, file:{name:'图片或附件',icon:'attachment'},
  link:{name:'网页链接',icon:'link'}, note:{name:'帮你记笔记',icon:'bulb'},
};


function TablePreview({text,format}:{text:string;format:DatasetFormat}) {
  const table = useMemo(() => {
    try { return structuredSample(text, format); } catch { return null; }
  }, [text,format]);
  if (!table) return <p>暂时无法预览，请编辑数据检查格式。</p>;
  return <div className="qd-dataset-table"><table aria-label="数据样例"><tbody>
    {table.rows.map((row,i)=><tr key={i}>{row.map((cell,j)=><td key={j} title={cell}>{cell}</td>)}</tr>)}
  </tbody></table><small>{format.toUpperCase()} · {table.rowCount} {format==='json' ? '项' : '行数据'}</small></div>;
}

function WorkbookPreview({sheets}:{sheets:DatasetSheet[]}) {
  const [active,setActive]=useState(0);
  const sheet=sheets[active] ?? sheets[0];
  if (!sheet) return null;
  const rows:DatasetSheet['rows']=[];
  for(const row of sheet.rows){
    if(row.cells.length)rows.push(row);
    if(rows.length===4)break;
  }
  const cols=[...new Set(rows.flatMap(row=>row.cells.map(c=>c.ref.replace(/\d+$/,''))))]
    .sort((a,b)=>a.length-b.length || a.localeCompare(b)).slice(0,5);
  return <div className="qd-dataset-table">
    <label>工作表<select aria-label="预览工作表" value={active} onChange={e=>setActive(Number(e.target.value))}>
      {sheets.map((s,i)=><option key={i} value={i}>{s.name}</option>)}</select></label>
    {cols.length>0 && <table aria-label="Excel 数据样例"><thead><tr><th>行</th>{cols.map(col=><th key={col}>{col}</th>)}</tr></thead>
      <tbody>{rows.map(row=><tr key={row.number}><th scope="row">{row.number}</th>{cols.map(col=>{
        const cell=row.cells.find(c=>c.ref===col+row.number);
        return <td key={col} title={cell?.formula ? '='+cell.formula : cell?.text}>{cell?.text || (cell?.formula && '='+cell.formula)}</td>;
      })}</tr>)}</tbody></table>}
    <small>已导入 {sheets.length} 张工作表 · 本表 {sheet.rows.length} 行</small>
  </div>;
}

function SourceDetails({source,title,nodeId,children}:{
  source:Source;title:string;nodeId:string;children:React.ReactNode;
}) {
  // Keep an opened worksheet's tab when folded, but never parse unopened files.
  const [visited,visit]=useState(false);
  return <details className="qd-dataset-source" onToggle={event=>{if(event.currentTarget.open)visit(true)}}>
    <summary><Icon name={source.kind==='file' && source.file.type.startsWith('image/') ? 'picture' : types[source.kind].icon} size={14}/>
      <span title={title}>{title}</span><Icon name="chevron-down" size={13}/></summary>
    {visited&&<>
      {source.kind==='structured' && <TablePreview format={source.format} text={source.text}/>}
      {source.kind==='text' && <p className="qd-dataset-excerpt">{source.text}</p>}
      {source.kind==='link' && <a href={source.url} rel="noreferrer" target="_blank">{source.url} ↗</a>}
      {source.kind==='note' && <small>关联自「帮你记」，使用笔记当前内容。</small>}
      {source.kind==='file' && source.sheets && <WorkbookPreview sheets={source.sheets}/>}
      {source.kind==='file' && <NoteFileCard noteId={nodeId} file={source.file} label={source.file.name}/>}
      {children}
    </>}
  </details>;
}

export function CanvasDatasetEditor({ dataset, nodeId, notes, save }: {
  dataset:CanvasDataset; nodeId:string; notes:readonly KnowledgeNote[]; save:SaveDataset;
}) {
  const [kind,setKind] = useState<SourceKind | ''>('');
  const [original,setOriginal] = useState<Source>();
  const [format,setFormat] = useState<DatasetFormat>('csv');
  const [text,setText] = useState('');
  const [noteId,setNoteId] = useState('');
  const [error,setError] = useState('');
  const [busy,setBusy] = useState(false);
  const lock = useRef(false), files = useRef<HTMLInputElement>(null);
  const sourceNames = useMemo(()=>new Map(notes.map(note=>[note.id,datasetNoteTitle(note)])),[notes]);
  const labels = useMemo(()=>dataset.sources.map(source=>
    datasetSourceTitle(source,id=>sourceNames.get(id))),[dataset.sources,sourceNames]);
  function open(next:SourceKind | '', source?:Source) {
    setError(''); setKind(next); setOriginal(source);
    setText(source?.kind==='text' || source?.kind==='structured' ? source.text : source?.kind==='link' ? source.url : '');
    setFormat(source?.kind==='structured' ? source.format : 'csv');
    setNoteId(source?.kind==='note' ? source.noteId : '');
  }
  async function run(operation:()=>Promise<void>) {
    if (lock.current) return;
    lock.current = true;
    setBusy(true); setError('');
    try { await operation(); }
    catch (cause) { setError(cause instanceof Error ? cause.message : '保存失败，请重试。'); }
    finally { lock.current = false; setBusy(false); }
  }
  async function persist(additions:Source[], previous?:Source) {
    if (!await save(draft => applyDatasetSources(draft, additions, previous))) throw Error('来源未能保存，请核对后重试。');
  }
  function submit() {
    void run(async()=>{
      const id=original?.id ?? crypto.randomUUID();
      let entry:Source;
      switch(kind) {
        case 'link': {
          const url=datasetUrl(text.trim());
          if (!url) throw Error('请输入可访问的 http 或 https 链接。');
          entry={id,kind,url}; break;
        }
        case 'note':
          if (!noteId || !sourceNames.has(noteId)) throw Error('请选择一篇笔记。');
          entry={id,kind,noteId}; break;
        case 'text':
          if (!text.trim()) throw Error('请输入文本。');
          entry=datasetUrl(text.trim()) && !/\s/.test(text.trim()) ? {id,kind:'link',url:datasetUrl(text.trim())} : {id,kind,text}; break;
        case 'structured':
          structuredSample(text,format);
          entry={id,kind,format,text,...(original?.kind==='structured' && original.fileName && {fileName:original.fileName})}; break;
        default: return;
      }
      await persist([entry], original);
      open('');
    });
  }
  async function upload(incoming: File[], replace?: Source, mode:'auto'|'file'|'table'='auto') {
    if (!incoming.length) return;
    await run(async()=>{
      await importDatasetFiles(incoming,save,replace,mode);
      open('');
    });
  }
  function transfer(event:ClipboardEvent<HTMLElement> | DragEvent<HTMLElement>) {
    const incoming='clipboardData' in event ? event.clipboardData : event.dataTransfer;
    event.stopPropagation();
    if (incoming.files.length) {
      event.preventDefault();
      if (kind && kind!=='file' && (text.trim() || noteId || original)) setError('请先保存或取消正在编辑的来源，再导入文件。');
      else void upload(Array.from(incoming.files), original, kind==='file' && !(original?.kind==='file' && original.sheets) ? 'file' : 'auto');
      return;
    }
    if ((event.target as HTMLElement).closest('input,select,textarea')) return;
    const value=incoming.getData('text/uri-list').split(/\r?\n/).find(line=>line && !line.startsWith('#')) || incoming.getData('text/plain');
    if (!value) return;
    event.preventDefault();
    if (kind) {
      const singleUrl = datasetUrl(value.trim()) && !/\s/.test(value.trim());
      setKind(singleUrl ? 'link' : value.includes('\t') && value.includes('\n') ? 'structured' : 'text');
      if (!singleUrl) setFormat('tsv');
      setText(value);
    } else void run(async()=>persist([pastedDatasetSource(value)]));
  }

  const previewLink = (kind==='link' || kind==='text') && datasetLinkInfo(text);
  return <section data-canvas-unsaved={busy || !!kind || undefined} className="qd-dataset-editor"  aria-label="数据集来源" onPaste={transfer} onDrop={transfer}
    onDragOver={event=>{event.preventDefault(); event.stopPropagation();}}>
    <div className="qd-dataset-heading"><strong>数据来源</strong><span>{dataset.sources.length}</span>
      <label className="qd-dataset-import" title="导入 Excel、CSV、TSV 或 JSON">导入表格
        <input type="file" aria-label="读入结构化数据文件" accept={tableFiles} multiple disabled={busy || !!original || !!text.trim() || !!noteId}
          onChange={event=>{const selected=Array.from(event.target.files ?? []);event.target.value='';void upload(selected,undefined,'table');}}/>
      </label></div>
    {dataset.original&&<button type="button" className="qd-dataset-import" title={dataset.original.name}
      onClick={()=>void run(async()=>{const reveal=desktopHost()?.revealRecognitionFile;if(!reveal)throw Error('请在原来的桌面客户端定位文件。');await reveal(dataset.original!.id);})}>定位 Excel 原件</button>}
    {dataset.sources.map((source,index)=><SourceDetails key={source.id} source={source} title={labels[index]} nodeId={nodeId}>
      <div className="qd-dataset-row-actions">
        <button type="button" disabled={busy} onClick={()=>open(source.kind,source)}>{source.kind==='file' ? '替换文件' : '编辑来源'}</button>
        <button type="button" disabled={busy} aria-label={'移除来源 '+labels[index]} onClick={()=>void run(async()=>{
          await persist([],source); if(original?.id===source.id) open('');
        })}><Icon name="trash" size={12}/>移除</button>
      </div>
    </SourceDetails>)}
    <label className="qd-dataset-type">添加来源<select aria-label="添加来源类型" disabled={busy}
      value={kind} onChange={event=>open(event.target.value as SourceKind)}>
      <option value="">选择类型…</option>{Object.entries(types).map(([value,type])=><option key={value} value={value}>{type.name}</option>)}
    </select></label>
    {kind && <div className="qd-dataset-form">
      {kind==='structured' && <>
        <label>格式<select aria-label="数据格式" value={format} onChange={event=>setFormat(event.target.value as DatasetFormat)}>
          <option value="csv">CSV</option><option value="tsv">TSV</option><option value="json">JSON</option>
        </select></label>
      </>}
      {(kind==='text'||kind==='structured') && <textarea aria-label={kind==='text'?'文本内容':'结构化数据内容'}
        maxLength={MAX_DATASET_TEXT} rows={4} placeholder={kind==='text'?'粘贴资料或写下要点':format==='json'?'[{"车站":"京都"}]':'第一行填写列名'} value={text} onChange={e=>setText(e.target.value)}/>}
      {kind==='link' && <input type="url" aria-label="来源网址" placeholder="https://" value={text} onChange={e=>setText(e.target.value)}/>}
      {previewLink && previewLink.type==='Google 地图' && <small role="status">{previewLink.type} · {previewLink.title}</small>}
      {kind==='note' && <select aria-label="关联帮你记笔记" value={noteId} onChange={e=>setNoteId(e.target.value)}>
        <option value="">选择笔记…</option>{notes.filter(note=>!note.archivedAt || note.id===noteId).map(note=>
          <option key={note.id} value={note.id}>{sourceNames.get(note.id)}</option>)}</select>}
      {kind==='file' && <><input ref={files} hidden type="file" multiple={!original} aria-label="上传图片或附件" disabled={busy}
        onChange={e=>{const selection=Array.from(e.target.files??[]);e.target.value='';void upload(selection,original,original?.kind==='file' && original.sheets ? 'auto' : 'file');}}/>
        <button type="button" className="qd-dataset-file" disabled={busy} onClick={()=>files.current?.click()}><Icon name="attachment" size={15}/>选择文件</button></>}
      <div className="qd-dataset-row-actions">{kind!=='file' && <button type="button" className="qd-source-apply" disabled={busy} onClick={submit}>{original?'保存来源':'添加来源'}</button>}
        <button type="button" disabled={busy} onClick={()=>open('')}>取消</button></div>
    </div>}
    {busy && <small role="status">正在保存来源…</small>}
    {error && <p role="alert">{error}</p>}
  </section>;
}
