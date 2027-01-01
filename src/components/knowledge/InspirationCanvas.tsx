import {IdeaWorkflowDirectory} from '../../../ui/workbench/IdeaWorkflowDirectory';
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import {
  canRefreshInspiration,
  createNodeConfiguration,
  type NodeConfiguration,
  type NodeCapability,
  connectInspirations,
  describeInspiration,
  emptyInspirationBoard,
  insertInspiration,
  removeInspiration,
  reverseInspiration,
  type InspirationBoard,
  type InspirationLink,
  type IdeaCard,
  type InspirationNode,
} from "../../data/inspirationCanvas";
import { KNOWLEDGE_FILES, type KnowledgeLibrary, type KnowledgeNote } from "../../data/knowledgeNotes";
import { mutateKnowledge, purgeDeletedNoteFiles } from "../../data/knowledgeStore";
import { Icon, type IconName } from "../ui/Icon";
import { InspirationStage, type CanvasSelection } from "./InspirationStage";
import { InspirationPicker } from "./InspirationPicker";
import { LinkCard, NoteFileCard } from "./NoteInlineCards";
import { safeNoteUrl } from '../../data/noteUrl';
import { saveOutputFile, removeOutputFile } from "../../data/outputFiles";
import type { OutputAttachment } from "../../data/types";
import { plainNoteBody } from "../../data/documentText";
import { createJapanTravelWorkflow } from "../../data/japanTravelWorkflow";
import { applyDatasetSources, datasetNoteTitle, datasetSourceTitle, type CanvasDataset } from "../../data/canvasDataset";
import { type CanvasMethod } from "../../data/canvasMethod";
import { desktopHost } from "../../integration/desktop";
import { createWorkflowCard, renameCanvasCard } from "../../data/canvasCards";
import { canvasCardMime, copyCanvasCard, pasteCanvasCard, readCopiedCanvasCard, type CopiedCanvasCard } from "../../data/canvasClipboard";
import { regionResultIds, type CanvasRunScope } from "../../data/canvasRegion";
import { remainingHotelCandidates, appendHotelVerification, updateHotelGroupStay } from "../../data/hotelVerification";
import { canvasRunIssue } from "../../data/canvasWorkflow";
import { CanvasLinkConditionsEditor } from "./CanvasLinkConditionsEditor";
import type { CanvasLinkCondition } from "../../data/canvasLinkConditions";
import { CanvasNodeGroup } from "./CanvasNodeGroup";
import { CanvasResultEditor } from "./CanvasResultEditor";
import { importDatasetFiles, pastedDatasetSource } from "../../data/importCanvasDataset";
import { CanvasDatasetEditor } from "./CanvasDatasetEditor";
import { CanvasMethodEditor } from "./CanvasMethodEditor";
import { NodeCapabilityEditor } from "./NodeCapabilityEditor";
import { createMethodBoard, activeMethodBoard, appendMethodFragment, editableMethodBoard, methodBoards, methodFileIds, switchMethodBoard } from "../../data/methodBoards";
import { pruneMethodLinks } from "../../data/deleteKnowledgeNote";
import { MethodLibraryDialog, type BoardAction } from "./MethodLibraryDialog";
import { MethodImportDialog } from "./MethodImportDialog";
import { IdeaCardEditor } from "./IdeaCardEditor";
import { MethodStepDetails } from "./MethodStepDetails";
import "./inspiration-canvas.css";
import "./method-workbench.css";
import "./node-configuration.css";

function noteText(note?: KnowledgeNote) {
  return note ? plainNoteBody(note.body).replace(/\s+/g, " ").trim() : "";
}

function LinkField({
  label,
  value,
  multiline,
  change,
}: {
  label: string;
  value: string;
  multiline?: boolean;
  change: (value: string) => Promise<boolean>;
}) {
  const [draft, setDraft] = useState(value);
  const editing = useRef(false);
  const sequence = useRef(0);
  const [failed, setFailed] = useState(false);
  async function save(text: string) {
    const ticket = ++sequence.current;
    const success = await change(text);
    if (ticket === sequence.current) setFailed(!success);
  }
  useEffect(() => {
    if (!editing.current) setDraft(value);
  }, [value]);
  const props = {
    value: draft,
    onFocus: () => {
      editing.current = true;
    },
    onBlur: () => {
      editing.current = false;
    },
    onChange: (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => {
      setDraft(e.target.value);
      void save(e.target.value);
    },
  };
  return (
    <div className="qd-logic-field-group">
      <label className="qd-logic-field">
        <span>{label}</span>
        {multiline ? (
          <textarea
            aria-label={label}
            {...props}
            rows={3}
            maxLength={1800}
            placeholder="写下要怎么衔接，或为什么这样安排"
          />
        ) : (
          <input aria-label={label} {...props} maxLength={36} placeholder="例如：前往" />
        )}
      </label>
      {failed && (
        <button className="qd-logic-retry" onClick={() => void save(draft)}>
          重试保存{label}
        </button>
      )}
    </div>
  );
}

function EvidenceNote({ node, library, step, open }: {
  node?: InspirationNode; library: KnowledgeLibrary; step: string; open: (id: string) => void;
}) {
  if (!node) return null;
  const idea = node.idea;
  const source = idea?.source;
  const note = library.notes.find(n => n.id === (source?.noteId ?? node.idea?.method?.sourceNote?.id ?? node.noteId));
  const version = source && note?.revision !== source.revision ? note?.history.find(v => v.revision === source.revision) : note;
  const quote = source && version ? version[source.field].slice(source.start,source.end) : '';
  return <div className="qd-logic-evidence">
    <small>{step}</small><strong>{idea?.title || note?.title || '来源已移除'}</strong>
    {idea?.detail && <p>{idea.detail}</p>}
    {idea?.method && <MethodStepDetails idea={idea}/>}
    {idea?.reference && ('url' in idea.reference ?
      <LinkCard url={idea.reference.url} label={idea.title}/> :
      <NoteFileCard noteId={node.noteId} file={idea.reference.file} label={idea.title}/>)}
    {note && <button onClick={() => open(note.id)}>{idea ? note.title : '打开原笔记'}<Icon name="external" size={14}/></button>}
    {quote && !idea?.method && <blockquote>{quote}</blockquote>}
    {source && !version && <small>原笔记有更新，提炼自第 {source.revision} 版。</small>}
    {!idea && note && <p>{noteText(note).slice(0,180)}</p>}
  </div>;
}

const blank = emptyInspirationBoard();
type CanvasProps = {
  initialSelection?: CanvasSelection;
  initialTemplateId?: string;
  initialBoardId?: string;
  library: KnowledgeLibrary;
  onOpenNote: (id: string) => void;
};
export function InspirationCanvas(props: CanvasProps) {
  const current = activeMethodBoard(props.library);
  const [focus, setFocus] = useState<{boardId: string; nodeId: string}>();
  const [directory,setDirectory]=useState(!props.initialSelection && !props.initialTemplateId && !props.initialBoardId);
  useEffect(()=>{if(props.initialSelection || props.initialTemplateId || props.initialBoardId)setDirectory(false);},[props.initialSelection?.kind,props.initialSelection?.id,props.initialTemplateId,props.initialBoardId]);
  useEffect(()=>{
    const show=()=>setDirectory(true);
    window.addEventListener('quandeck:workbench-open-workflows',show);
    return ()=>window.removeEventListener('quandeck:workbench-open-workflows',show);
  },[]);
  const showDirectory=(value:boolean)=>{
    setDirectory(value);
    requestAnimationFrame(()=>document.querySelector<HTMLElement>(value?'.qi-flow-hero-content h1':'.qi-workflow-back')?.focus({preventScroll:true}));
  };
  const consumeFocus = useCallback(() => setFocus(undefined), []);
  return <CanvasEditor directory={directory} setDirectory={showDirectory} focus={focus} requestFocus={setFocus} consumeFocus={consumeFocus} key={[current?.id,props.initialTemplateId,props.initialSelection?.kind,props.initialSelection?.id].join(':')} {...props}/>;
}
type CanvasFocus = { boardId: string; nodeId: string };
function CanvasEditor({directory,setDirectory,initialSelection, initialTemplateId, library, onOpenNote, focus, requestFocus, consumeFocus}: CanvasProps & {
  directory:boolean;setDirectory:(value:boolean)=>void;focus?: CanvasFocus;
  requestFocus: (target: CanvasFocus) => void;
  consumeFocus: () => void;
}) {
  const current = activeMethodBoard(library);
  const board = current?.board ?? blank;
  const [action,setAction] = useState<BoardAction|undefined>(initialTemplateId ? 'templates' : undefined);
  const [drawer,setDrawer] = useState(Boolean(initialSelection));
  const [expanded,setExpanded] = useState(false);
  const [importing,setImporting] = useState(false);
  const [nodeGroup,setNodeGroup] = useState(false);
  const [running,setRunning] = useState(false);
  const [regionTool,setRegionTool] = useState(false);
  const [runningIds,setRunningIds] = useState<string[]>([]);
  const lastScopes = useRef(new Map<string,CanvasRunScope>());
  const runLock = useRef(false);
  const runIssue = canvasRunIssue(board);
  const [menu,setMenu] = useState(false);
  const [picker, setPicker] = useState<"extract" | "manual" | null>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const [selection, select] = useState<CanvasSelection>(initialSelection ?? null);
  const [wireFrom, setWireFrom] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [pending, setPending] = useState(0);
  const [inserted, setInserted] = useState<string | null>(null);
  const wrap = useRef<HTMLDivElement>(null);
  const originals = useMemo(()=>new Map(library.notes.map(note => [note.id,note])),[library.notes]);
  const notes = useMemo(
    () => {
      const sourceTitle=(id:string)=>datasetNoteTitle(originals.get(id));
      return new Map(board.nodes.map(node => {
        const note = originals.get(node.idea?.source?.noteId ?? node.idea?.method?.sourceNote?.id ?? node.noteId);
        const title = node.displayTitle || node.idea?.title || note?.title || "原笔记已移除";
        const typeLabel = node.idea?.method?.component || (node.idea?.origin === "manual" ? "我的灵感" : node.idea?.origin === "reference" ? "参考资料" : node.idea ? "笔记中的灵感" : "原有笔记");
        const sources=node.dataset?.sources.slice(-4).reverse().map(source=>({source,title:datasetSourceTitle(source,sourceTitle)}));
        return [node.noteId,{title, note, typeLabel,sources}];
      }));
    },
    [originals,board.nodes],
  );
  const placed = new Map(board.nodes.map(node => [node.noteId,node]));
  const edge =
    selection?.kind === "link" ? board.links.find((link) => link.id === selection.id) : undefined;
  const selectedNode =
    selection?.kind === "note"
      ? board.nodes.find((node) => node.noteId === selection.id)
      : undefined;


  useEffect(() => {
    if (!focus || current?.id !== focus.boardId) return;
    select({kind: "note", id: focus.nodeId});
    setDrawer(true);
    setInserted(focus.nodeId);
    consumeFocus();
  }, [current?.id, focus, consumeFocus]);

  useEffect(() => {
    if (picker || !inserted || !wrap.current) return;
    const node = Array.from(wrap.current.querySelectorAll<HTMLElement>("[data-drag-note]")).find(
      (el) => el.dataset.dragNote === inserted,
    );
    if (!node) return;
    if (wrap.current.querySelector('[data-workflow-method]') && selection?.id===inserted) {
      setInserted(null);
      return;
    }
    const frame = wrap.current.querySelector<HTMLElement>(".qd-logic-stage-scroll")!;
    const nodeRect = node.getBoundingClientRect(),
      frameRect = frame.getBoundingClientRect();
    if (
      nodeRect.right > frameRect.right ||
      nodeRect.left < frameRect.left ||
      nodeRect.bottom > frameRect.bottom ||
      nodeRect.top < frameRect.top
    )
      frame.scrollBy(
        nodeRect.left - frameRect.left - (frame.clientWidth - nodeRect.width) / 2,
        nodeRect.top - frameRect.top - (frame.clientHeight - nodeRect.height) / 2,
      );
    setInserted(null);
  }, [picker, inserted, board.nodes]);

  async function write(update:(fresh:KnowledgeLibrary)=>void, cleanup=false) {
    setError("");
    setPending(count=>count+1);
    try {
      const result=await mutateKnowledge(fresh=>{
        const before=cleanup ? methodFileIds(fresh) : undefined;
        update(fresh);
        if(cleanup) pruneMethodLinks(fresh);
        if(before?.size) {
          const after=methodFileIds(fresh);
          const removed=[...before].filter(id=>!after.has(id));
          if(removed.length)fresh.orphanedNoteFiles=[...new Set([...(fresh.orphanedNoteFiles??[]),...removed])];
        }
      });
      if(cleanup && result.orphanedNoteFiles?.length) void purgeDeletedNoteFiles().catch(()=>setError("已删除，参考文件将在下次清理。"));
      return result;
    } catch(cause) {
      setError(cause instanceof Error?cause.message:"画布保存失败，请重试。");
    } finally {setPending(count=>count-1);}
  }
  function edit(update:(draft:InspirationBoard,fresh:KnowledgeLibrary)=>void,cleanup=false) {
    if(!current) return Promise.resolve(undefined);
    return write(fresh=>update(editableMethodBoard(fresh,current.id),fresh),cleanup);
  }
  async function importFragment(fragment:InspirationBoard) {
    const result=await edit((draft,fresh)=>{
      for(const node of fragment.nodes) {
        const src=node.idea?.source;
        const origin=src?{id:src.noteId,revision:src.revision}:node.idea?.method?.sourceNote;
        if(origin && !fresh.notes.some(note=>note.id===origin.id && note.revision===origin.revision && !note.archivedAt)) throw Error("导入的笔记已更新，请重新识别。");
      }
      appendMethodFragment(draft,fragment);
    });
    if(result && fragment.nodes[0]) {setInserted(fragment.nodes[0].noteId);selectItem(null);}
    return !!result;
  }
  async function addCards(cards: IdeaCard[], referenceFor?: string) {
    if (!cards.length) return false;
    const result = await edit((draft,fresh) => {
      for (const {id,idea} of cards) {
        if (idea.source && !fresh.notes.some(n => n.id === idea.source!.noteId && n.revision === idea.source!.revision && !n.archivedAt))
          throw Error("提炼后的原笔记有更新，请重新提炼。");
        const prior = placed.get(id)?.idea;
        if (prior && canRefreshInspiration(prior,idea)) {
          const target = draft.nodes.find(node => node.noteId === id);
          if (!target?.idea || target.idea.origin !== "extracted" || target.idea.source?.noteId !== idea.source?.noteId)
            throw Error("画布上的灵感已变化，请重新提炼。");
          if (canRefreshInspiration(target.idea,idea)) {
            if (target.idea.title !== prior.title || target.idea.detail !== prior.detail)
              throw Error("这条灵感刚更新过，请重新提炼。");
            target.idea = idea;
          }
        } else {
          insertInspiration(draft,id,idea);
        }
        if (referenceFor && draft.nodes.some(n => n.noteId === referenceFor)) {
          const link = connectInspirations(draft,referenceFor,id);
          link.label = "参考";
        }
      }
    });
    if (result) {
      selectItem({kind:"note",id:cards[0].id}); setInserted(cards[0].id);
    }
    return !!result;
  }
  async function addReferences(files: File[], rawUrl: string) {
    const saved: OutputAttachment[] = [];
    let persisted = false;
    try {
      const cards: IdeaCard[] = [];
      for (const file of files) {
        const stored = await saveOutputFile(KNOWLEDGE_FILES,file);
        saved.push(stored);
        cards.push({id:"ref-" + stored.id,idea:{origin:"reference",title:stored.name,detail:"",reference:{file:stored}}});
      }
      const url = safeNoteUrl(rawUrl.trim());
      if (!files.length && url) cards.push({id:"ref-" + crypto.randomUUID(),idea:{origin:"reference",title:new URL(url).host,detail:"",reference:{url}}});
      persisted = await addCards(cards, selectedNode?.idea?.origin === 'reference' ? undefined : selectedNode?.noteId);
    } catch (cause) { setError(cause instanceof Error ? cause.message : "参考资料保存失败"); }
    finally { if (!persisted) await Promise.allSettled(saved.map(file => removeOutputFile(KNOWLEDGE_FILES,file.id))); }
  }
  function cloneCard(card: CopiedCanvasCard) {
    let id = "";
    void edit(draft => {id = pasteCanvasCard(draft,card);}).then(saved => {
      if (saved) {setRegionTool(false); setInserted(id); selectItem({kind:"note",id});}
    });
  }
  function captureCard(node: InspirationNode): CopiedCanvasCard {
    return {node, title:notes.get(node.noteId)?.title ?? "卡片",
      originalNoteId: !node.idea && library.notes.some(note => note.id === node.noteId) ? node.noteId : undefined};
  }
  function copy(event: React.ClipboardEvent) {
    if (!selectedNode || (event.target as Element).closest('input,textarea,[contenteditable=true],dialog') ||
      window.getSelection()?.toString()) return;
    const card = captureCard(selectedNode);
    event.clipboardData.setData(canvasCardMime, copyCanvasCard(card));
    event.clipboardData.setData("text/plain", card.title);
    event.preventDefault();
  }
  function transfer(event: React.DragEvent | React.ClipboardEvent) {
    if ((event.target as Element).closest("input,textarea,dialog,[contenteditable=true]")) return;
    if ("clipboardData" in event) {
      const card = readCopiedCanvasCard(event.clipboardData.getData(canvasCardMime));
      if (card) { event.preventDefault(); cloneCard(card); return; }
    }
    if ((event.target as Element).closest(".qd-node-expanded")) return;
    const data = "clipboardData" in event ? event.clipboardData : event.dataTransfer;
    const files = Array.from(data.files);
    const url = data.getData("text/uri-list").split(/\r?\n/).find(line => line && !line.startsWith("#")) || data.getData("text/plain");
    const targetId = (event.target as Element).closest<HTMLElement>('[data-move-card]')?.dataset.moveCard;
    const target = targetId ? placed.get(targetId) : selectedNode;
    if (target?.dataset && (files.length || url.trim())) {
      event.preventDefault();
      const save = (update:(dataset:CanvasDataset)=>void) => writeDataset(update,target.noteId);
      setPending(count=>count+1);
      void (async () => {
        try {
          if (files.length) await importDatasetFiles(files,save);
          else {
            const addition = pastedDatasetSource(url);
            await save(dataset=>applyDatasetSources(dataset,[addition]));
          }
        } catch (cause) { setError(cause instanceof Error ? cause.message : '数据未能导入。'); }
        finally { setPending(count=>count-1); }
      })();
      return;
    }
    if (!files.length && !safeNoteUrl(url.trim())) return;
    event.preventDefault();
    void addReferences(files,url);
  }
  function selectItem(item: CanvasSelection) {
    if (item) setRegionTool(false);
    select(item);
    setDrawer(!!item);setMenu(false);
  }
  function connect(from: string, to: string) {
    setWireFrom(null);
    select(null);
    void edit((draft) => {
      connectInspirations(draft, from, to);
    }).then((result) => {
      const link = result && methodBoards(result).find(item=>item.id===current?.id)?.board.links.find(
        (item) => item.from === from && item.to === to,
      );
      if (link) selectItem({ kind: "link", id: link.id });
    });
  }
  async function setField(original: InspirationLink, field: "label" | "detail", value: string) {
    const saved = await edit((draft) => {
      const target = draft.links.find((item) => item.id === original.id);
      if (!target) throw new Error("这条连线已移除。");
      if (field === "detail" && target.from !== original.from) target.reverseDetail = value;
      else target[field] = value;
    });
    return Boolean(saved);
  }
  async function setLinkConditions(original: InspirationLink, conditions: CanvasLinkCondition[]) {
    return Boolean(await edit(draft => {
      const target = draft.links.find(link => link.id === original.id);
      if (!target || target.from !== original.from || target.to !== original.to ||
        JSON.stringify(target.conditions ?? []) !== JSON.stringify(original.conditions ?? []))
        throw Error("连线已变更，请核对后重试。");
      if (conditions.length) target.conditions = conditions;
      else delete target.conditions;
    }));
  }
  function tool(icon:IconName,label:string,run:()=>void) {
    return <button type="button" aria-label={label} title={label} onClick={run}><Icon name={icon} size={18}/><span>{label}</span></button>;
  }
  function clear() {selectItem(null);setWireFrom(null);}
  const returnTo = useRef<CanvasSelection>(null);
  function closeEditor() {
    returnTo.current = selection;
    clear();
  }
  // Restore in the closing commit. The next frame can already belong to another port.
  useLayoutEffect(() => {
    const target = returnTo.current;
    returnTo.current = null;
    if (!target || selection) return;
    const control = target.kind === "note" ? "data-drag-note" : "data-edge-label";
    const trigger = Array.from(wrap.current?.querySelectorAll<HTMLButtonElement>("button["+control+"]") ?? [])
      .find(el => el.getAttribute(control) === target.id);
    trigger?.focus({ preventScroll: true });
  }, [selection]);
  async function createTravelBoard() {
    const workflow = createJapanTravelWorkflow();
    const result = await write(fresh => {
      const names = new Set(methodBoards(fresh).map(item => item.title));
      const base = "日本行前规划";
      let name = base;
      for (let sequence = 2; names.has(name); sequence++) name = base + " " + sequence;
      createMethodBoard(fresh, name);
      fresh.inspirationCanvas = structuredClone(workflow);
    });
    const created = result && activeMethodBoard(result);
    const hotel = created?.board.nodes.find(node => node.configuration?.capability === "hotel");
    if (created && hotel) requestFocus({boardId: created.id, nodeId: hotel.noteId});
    return !!result;
  }
  async function addNode(kind:NodeCapability|'dataset'|'method'|'result', title?:string) {
    const id = kind + "-" + crypto.randomUUID();
    const saved = await edit(draft => createWorkflowCard(draft,kind,id,title));
    if (saved) {
      setNodeGroup(false);
      setInserted(id);
      selectItem({kind:"note",id});
    }
  }
  async function deleteCard(id:string) {
    const saved = await edit(draft=>removeInspiration(draft,id),true);
    if (saved) clear();
    return !!saved;
  }
  async function runWorkflow(scope?: CanvasRunScope) {
    if (!current || runLock.current || pending || runIssue) return;
    const targetIds = scope ? regionResultIds(board,scope) : board.nodes.filter(node=>node.resultCard).map(node=>node.noteId);
    if (scope && !targetIds.length) {setError("所选范围已变更，请重新框选。"); return;}
    if (wrap.current?.querySelector('[data-canvas-unsaved="true"], .qd-logic-retry')) {
      setError("请先保存或取消卡片里正在编辑的内容，再运行。");
      return;
    }
    if (!scope) lastScopes.current.clear();
    else targetIds.forEach(id => lastScopes.current.set(id,scope));
    setRunningIds(targetIds); setRegionTool(false);
    const startedAt = new Date().toISOString();
    const focusResult=(id:string)=>{setInserted(id);selectItem({kind:"note",id});};
    runLock.current=true;
    setRunning(true);
    setError("");
    try {
      const host = desktopHost();
      if (!host?.runCanvasWorkflow) throw Error("请在桌面客户端连接 Agent 后运行画布。");
      const {resultIds} = await host.runCanvasWorkflow({boardId:current.id, ...(scope && {scope})});
      if (resultIds[0]) focusResult(resultIds[0]);
    } catch (cause) {
      const raw = cause instanceof Error ? cause.message : "运行失败，请重试。";
      const message = raw.replace(/^Error invoking remote method '[^']+':\s*(?:Error:\s*)?/i,'').trim() || "运行失败，请重试。";
      // A different run or changed inputs own their results. Never mark them as failed here.
      if (!targetIds.length || /正在运行|运行期间.*变更/.test(message)) {
        setError(message);
      } else {
        const saved=await edit(draft=>{
          for (const node of draft.nodes) {
            const prior = board.nodes.find(original=>original.noteId===node.noteId)?.resultCard;
            if (node.resultCard && targetIds.includes(node.noteId) && JSON.stringify(node.resultCard)===JSON.stringify(prior)) {
              node.resultCard.failure={message,at:startedAt};
            }
          }
        });
        if (saved) focusResult(targetIds[0]);
      }
    } finally {runLock.current=false;setRunning(false);setRunningIds([]);}
  }
  async function writeDataset(update: (dataset: CanvasDataset) => void, nodeId = selectedNode?.noteId) {
    if (!nodeId) return false;
    return !!await edit((draft, fresh) => {
      const node = draft.nodes.find(item => item.noteId === nodeId);
      if (!node?.dataset) throw Error("这张数据卡已移除。");
      const data = node.dataset;
      update(data);
      for (const source of data.sources) {
        if (source.kind === "note" && !fresh.notes.some(note => note.id === source.noteId)) {
          throw Error("这篇笔记已删除，请重新选择。");
        }
      }
    }, true);
  }

  async function writeMethod(method: CanvasMethod, expected?: CanvasMethod, places?:InspirationNode['transitPlaces']) {
    if (!selectedNode) return false;
    return !!await edit(draft => {
      const node = draft.nodes.find(item => item.noteId === selectedNode.noteId);
      if (!node) throw Error("该节点已删除。");
      if (expected && JSON.stringify(node.methodCall) !== JSON.stringify(expected)) throw Error("方法已修改，请重新运行。");
      node.methodCall = method;
      if(method.tool!=='google-transit')delete node.transitPlaces;
      else if(places)node.transitPlaces=places;
    });
  }
  async function configure(patch: Partial<NodeConfiguration>,place?:InspirationNode['locationPlace']) {
    if (!selectedNode) return false;
    const saved = await edit(draft => {
      const node = draft.nodes.find(item => item.noteId === selectedNode.noteId);
      if (!node) throw Error("这个节点已被移除。");
      node.configuration = { ...(node.configuration ?? createNodeConfiguration()), ...patch };
      if ('location' in patch) {
        if(place && place.label===patch.location)node.locationPlace=place;
        else delete node.locationPlace;
      }
    });
    return !!saved;
  }
  const hotelCount = selectedNode?.resultCard ? remainingHotelCandidates(board,selectedNode.noteId).length : 0;
  async function addHotelSteps(sourceId: string) {
    let ids: string[] = [];
    const saved = await edit(draft=>{ids=appendHotelVerification(draft,sourceId);});
    if (saved && ids[0]) {setInserted(ids[0]); selectItem({kind:"note",id:ids[0]});}
  }
  const nodeEditor = selectedNode && drawer ? (
    <div className="qd-node-expanded-content">
      <header className="qd-node-expanded-head">
        <Icon name={selectedNode.dataset ? "table" : selectedNode.methodCall ? "flask" : "sliders"} size={16}/>
        <h3>{selectedNode.resultCard ? "结果卡" : selectedNode.dataset ? "编辑数据集" : selectedNode.methodCall ? "编辑方法" : "节点设置"}</h3>
        <button data-qd-dismiss type="button" title="收起卡片" aria-label={selectedNode.methodCall ? '收起方法编辑器' : '关闭说明'}
        onClick={closeEditor}><Icon name="close" size={15}/></button>
      </header>
      {selectedNode.dataset && <CanvasDatasetEditor key={"dataset:"+selectedNode.noteId} nodeId={selectedNode.noteId} dataset={selectedNode.dataset} notes={library.notes} save={writeDataset}/>}
      {selectedNode.methodCall && <CanvasMethodEditor key={"method:"+selectedNode.noteId} nodeId={selectedNode.noteId} method={selectedNode.methodCall} board={board} notes={library.notes} save={writeMethod}
        saveGroupStay={selectedNode.methodCall.hotelCheck ? async stay=>!!await edit(draft=>updateHotelGroupStay(draft, selectedNode.noteId,stay)) : undefined}/>}
      {selectedNode.resultCard && <CanvasResultEditor key={"result:"+selectedNode.noteId} value={selectedNode.resultCard} cardTitle={id=>notes.get(id)?.title}
        running={runningIds.includes(selectedNode.noteId)} openInput={id=>{setInserted(id);selectItem({kind:"note",id});}} retry={()=>void runWorkflow(lastScopes.current.get(selectedNode.noteId))}
        saveExpectation={async (original,next)=>!!await edit(draft=>{
          const card = draft.nodes.find(n=>n.noteId===selectedNode.noteId)?.resultCard;
          if (!card || card.expectation!==original) throw Error("结果要求刚有变化，请重新打开卡片核对。");
          card.expectation=next;
        })}/>}
      {hotelCount > 0 && <button type="button" className="qd-card-edit" title="逐家查询 Booking、Agoda、Trip.com"
        onClick={()=>void addHotelSteps(selectedNode.noteId)}><Icon name="search" size={14}/>添加 {hotelCount} 个酒店核实节点</button>}
      {!selectedNode.resultCard && (selectedNode.configuration || (!selectedNode.dataset && !selectedNode.methodCall)) &&
        <NodeCapabilityEditor key={"params:" + selectedNode.noteId} configuration={selectedNode.configuration} locationPlace={selectedNode.locationPlace} defaultOutput={selectedNode.idea?.method?.output} save={configure}/>}
      {(!selectedNode.resultCard && !selectedNode.dataset && !selectedNode.methodCall || selectedNode.idea?.method) && <details className="qd-node-origin" key={"source:" + selectedNode.noteId} open={selectedNode.idea?.origin !== "manual"}>
        <summary>内容与来源</summary>
        <EvidenceNote node={selectedNode} library={library} step={notes.get(selectedNode.noteId)!.typeLabel} open={onOpenNote} />
      </details>}
      {selectedNode.idea && <IdeaCardEditor key={"idea:"+selectedNode.noteId} node={selectedNode} save={async (original,next)=>{
        const saved=await edit(draft=>{
          const target=draft.nodes.find(n=>n.noteId===selectedNode.noteId);
          if(!target?.idea || JSON.stringify(target.idea)!==JSON.stringify(original)) throw Error("卡片刚有变化，请关闭编辑后再试。");
          target.idea=next;
        });
        return Boolean(saved);
      }}/>}
      {board.nodes.length > 1 && <label className="qd-node-input-picker">
        <span><Icon name="enter" size={13}/>关联输入</span>
        <select aria-label="关联输入节点" value="" onChange={e => {
          const from = e.target.value;
          if (!from) return;
          void edit(draft => {
            const edge = connectInspirations(draft, from, selectedNode.noteId);
            if (edge.label === "接着") edge.label = "提供输入";
          });
        }}>
          <option value="">选择提供信息的卡片</option>
          {board.nodes.filter(node => node.noteId !== selectedNode.noteId && !board.links.some(link => link.from === node.noteId && link.to === selectedNode.noteId)).map(node =>
            <option key={node.noteId} value={node.noteId}>{notes.get(node.noteId)?.title}</option>)}
        </select>
      </label>}
      {board.links.some(link => link.from === selectedNode.noteId || link.to === selectedNode.noteId) && <section className="qd-node-connections" aria-label="相连步骤">
        <h4>相连步骤</h4>
        {board.links.filter(link => link.from === selectedNode.noteId || link.to === selectedNode.noteId).map(link => {
          const outgoing = link.from === selectedNode.noteId;
          const peer = notes.get(outgoing ? link.to : link.from);
          return <button type="button" key={link.id} onClick={() => selectItem({ kind: "link", id: link.id })}>
            <small>{outgoing ? "传给" : "来自"}</small><strong>{peer?.title || "灵感"}</strong><span>{link.label}</span><Icon name="chevron-right" size={12}/>
          </button>;
        })}
      </section>}
      <div className="qd-logic-actions">
        <button title="创建卡片副本（也可使用 ⌘/Ctrl+C、⌘/Ctrl+V）" onClick={()=>cloneCard(captureCard(selectedNode))}>
          <Icon name="copy" size={14}/>创建副本
        </button>
        <button onClick={() => {selectItem(null);setWireFrom(selectedNode.noteId);}}>
          <Icon name="link" size={14} />
          从这里连线
        </button>
        <button
          onClick={() =>
            void edit((draft) => removeInspiration(draft, selectedNode.noteId),true).then(result => {if(result)clear();})
          }
        >
          <Icon name="trash" size={14} />
          从画布移除
        </button>
      </div>
    </div>
  ) : null;
  const edgeEditor = edge && drawer ? (
    <div className="qd-node-expanded-content" key={edge.id + ":" + edge.from}>
      <header className="qd-node-expanded-head">
        <Icon name="link" size={16}/><h3>连线说明</h3>
        <button data-qd-dismiss type="button" title="收起连线" aria-label="关闭说明" onClick={closeEditor}><Icon name="close" size={15}/></button>
      </header>
      <div className="qd-logic-route">
        <b>{notes.get(edge.from)?.title || "原笔记已移除"}</b>
        <span>
          {edge.label || "接着"} <Icon name="arrow-right" size={13} />
        </span>
        <b>{notes.get(edge.to)?.title || "原笔记已移除"}</b>
      </div>
      <p className="qd-logic-sentence">
        {describeInspiration(
          notes.get(edge.from)?.title || "起点笔记",
          notes.get(edge.to)?.title || "终点笔记",
          edge.label,
        )}
      </p>
      <CanvasLinkConditionsEditor conditions={edge.conditions ?? []}
        hotel={[placed.get(edge.from), placed.get(edge.to)].some(node => node && (node.configuration?.capability === 'hotel' ||
          /酒店|住宿|旅馆|旅館|hotel/i.test([notes.get(node.noteId)?.title, node.idea?.detail, node.methodCall?.output,
            node.methodCall?.query, ...(node.methodCall?.steps ?? []), node.resultCard?.expectation].join(' '))))}
        save={(conditions, original) => setLinkConditions({...edge, conditions:original}, conditions)}/>
      <LinkField
        label="连线名称"
        value={edge.label}
        change={(v) => setField(edge, "label", v)}
      />
      <LinkField
        label="补充说明"
        value={edge.detail}
        multiline
        change={(v) => setField(edge, "detail", v)}
      />
      <div className="qd-logic-actions">
        <button onClick={() => void edit((draft) => reverseInspiration(draft, edge.id))}>
          <Icon name="refresh" size={14} />
          反转方向
        </button>
        <button
          onClick={() =>
            void edit((draft) => {
              draft.links = draft.links.filter((link) => link.id !== edge.id);
            },true).then(result=>{if(result)clear();})
          }
        >
          <Icon name="trash" size={14} />
          删除连线
        </button>
      </div>
      <div className="qd-logic-sources">
        <EvidenceNote node={board.nodes.find(n => n.noteId === edge.from)} library={library} step="起点" open={onOpenNote}/>
        <EvidenceNote node={board.nodes.find(n => n.noteId === edge.to)} library={library} step="终点" open={onOpenNote}/>
      </div>
    </div>
  ) : null;
  const available=methodBoards(library);
  const [shelfTemplate,pickTemplate]=useState('');
  async function writeFromDirectory(update:Parameters<typeof write>[0],cleanup=false) {
    const saved=await write(update,cleanup);
    if(saved && activeMethodBoard(saved)?.id!==current?.id)setDirectory(false);
    return saved;
  }
  async function useTravel() {if(await createTravelBoard())setDirectory(false);}
  if(directory)return <>
    <IdeaWorkflowDirectory library={library} pending={!!pending} error={error} write={write}
      onCreate={()=>setAction('create')} onTemplates={()=>{pickTemplate('');setAction('templates');}}
      onBoard={async id=>{if(id===current?.id || await write(fresh=>switchMethodBoard(fresh,id)))setDirectory(false);}}
      onTemplate={id=>{pickTemplate(id);setAction('templates');}} onTravel={()=>void useTravel()}/>
    {action && <MethodLibraryDialog key={action} initialTemplateId={shelfTemplate||undefined} action={action} current={current} library={library}
      write={writeFromDirectory} createTravel={async()=>{const ok=await createTravelBoard();if(ok)setDirectory(false);return ok;}} close={()=>setAction(undefined)}
      onBrowseTemplates={()=>{pickTemplate('');setAction('templates');}}/>}
  </>;
  return (
    <section ref={wrap} className="qd-inspiration qd-flow-workbench" aria-label="灵感逻辑" tabIndex={0} onCopy={current?copy:undefined} onPaste={current?transfer:undefined} onDrop={current?transfer:undefined}
      onKeyDown={e=>{if(e.key==="Escape" && !(e.target as Element).closest("dialog")){clear(); setRegionTool(false);}}}
      onDragOver={event => { if (current && event.dataTransfer.types.some(t => ["Files","text/uri-list","text/plain"].includes(t))) event.preventDefault(); }}>
      <div className="qd-logic-board">
        <header className="qd-method-head qd-detail-titlebar qd-centered-header">
          <div className="qd-header-start"><button type="button" className="qi-workflow-back" title="返回画布列表" aria-label="返回画布列表" onClick={()=>{setAction(undefined);setDirectory(true);}}><Icon name="chevron-left" size={17}/></button>
          </div>
          <div className="qd-method-head-start qd-header-controls qd-header-center">
            {current && <label className="qd-board-switch"><Icon name="merge" size={17}/><select aria-label="切换画布" value={current.id} onChange={e=>{const id=e.target.value;void write(fresh=>switchMethodBoard(fresh,id));}}>
              {available.map(item=><option key={item.id} value={item.id}>{item.title}</option>)}
            </select><Icon name="chevron-down" size={14}/></label>}
            <button className="qd-method-new" title="新建画布" aria-label="新建画布" onClick={()=>setAction("create")}><Icon name="plus" size={16}/></button>
            {current && <div className="qd-board-menu">
              <button title="画布设置" aria-label="画布设置" aria-expanded={menu} onClick={()=>setMenu(!menu)}><Icon name="sliders" size={16}/></button>
              {menu && <div>{tool("pencil","重命名画布",()=>{setMenu(false);setAction("rename");})}{tool("trash","删除画布",()=>{setMenu(false);setAction("delete");})}</div>}
            </div>}
          </div>
          <div className="qd-method-head-end qd-header-end">
            <button onClick={()=>setAction("templates")}><Icon name="folder" size={16}/><span>方法模板库</span></button>
            {current && <button className="qd-method-save" disabled={!board.nodes.length} onClick={()=>setAction("save")}><Icon name="inbox" size={16}/><span>存为模板</span></button>}
            {current && <>
              <span className="qd-workflow-summary" id="qd-workflow-summary">{running ? "Agent 正在处理画布…" : runIssue || "将发送全部 "+board.nodes.length+" 张卡片和 "+board.links.length+" 条连线"}</span>
              <button className="qd-workflow-run" type="button" aria-label="运行" aria-describedby="qd-workflow-summary"
                disabled={!!runIssue || running || pending>0} onClick={()=>void runWorkflow()}><Icon name="play" size={15}/>{running ? "运行中…" : "运行"}</button>
            </>}
          </div>
        </header>
        {error && <p className="qd-method-error" role="alert">{error}<button data-qd-dismiss aria-label="关闭提示" onClick={()=>setError("")}><Icon name="close" size={14}/></button></p>}
        {current ? <>
        <nav aria-label="画布工具" className="qd-method-rail" data-expanded={expanded}>
          <button aria-label={expanded?"折叠工具栏":"展开工具栏"} aria-expanded={expanded} title={expanded?"折叠工具栏":"展开工具栏"} onClick={()=>setExpanded(!expanded)}><Icon name={expanded?"chevron-left":"chevron-right"} size={16}/><span>画布工具</span></button>
          <button type="button" aria-label="框选范围" aria-pressed={regionTool} title="框选范围"
            disabled={running || !board.nodes.length} onClick={()=>{clear();setRegionTool(!regionTool);}}>
            <Icon name="marquee" size={18}/><span>框选范围</span>
          </button>
          {tool("plus","新建灵感",()=>setPicker("manual"))}
          {tool("table","新建数据集",()=>void addNode("dataset"))}
          {tool("flask","新建方法",()=>void addNode("method"))}
          {tool("home","添加节点",()=>setNodeGroup(true))}
          {tool("inbox","新建结果",()=>void addNode("result"))}
          {tool("bulb","灵感提炼",()=>setPicker("extract"))}
          {tool("merge","灵感识别",()=>setImporting(true))}
          {tool("attachment","加入参考",()=>fileInput.current?.click())}
          {tool("help-circle","画布说明",()=>{select(null);setMenu(false);setDrawer(!drawer || !!selection);})}
        </nav>
        <input ref={fileInput} type="file" multiple hidden onChange={e => { void addReferences(Array.from(e.target.files ?? []),""); e.target.value = ""; }}/>
        <InspirationStage
          key={current.id}
          openTemplates={()=>setAction("templates")}
          nodeEditor={nodeEditor}
          runningIds={runningIds}
          regionTool={regionTool}
          closeRegion={()=>setRegionTool(false)}
          runRegion={scope=>void runWorkflow(scope)}
          busy={running || pending>0}
          edgeEditor={edgeEditor}
          board={board}
          notes={notes}
          selection={selection}
          select={selectItem}
          renameCard={async (id,original,next)=>!!await edit((draft,fresh)=>{
            renameCanvasCard(draft,id,original,next,fresh.notes.find(n=>n.id===id)?.title);
          })}
          deleteCard={deleteCard}
          wireFrom={wireFrom}
          setWireFrom={setWireFrom}
          connect={connect}
          insert={() => setPicker("extract")}
          move={async (id, point) => {
            await edit((draft) => {
              const node = draft.nodes.find((n) => n.noteId === id);
              if (node) {
                node.x = point.x;
                node.y = point.y;
              }
            });
          }}
        />
        <div className="qd-method-count" role="status">{pending?"正在保存…":board.nodes.length+" 张卡片 · "+board.links.length+" 条连线"}</div>
        </> : <div className="qd-method-blank"><Icon name="merge" size={28}/><h3>新建你的第一张画布</h3><button className="qd-method-main-action" onClick={()=>setAction("create")}>创建画布</button></div>}
      </div>
      {current && drawer && !selection && <aside className="qd-logic-inspector" aria-label="画布说明">
        <header>
          <Icon name="help-circle" size={17} />
          <h3>画布说明</h3>
          <button data-qd-dismiss aria-label="关闭说明" onClick={closeEditor}><Icon name="close" size={17}/></button>
        </header>

          <div className="qd-logic-instructions">
            <p>这些灵感之间，是什么关系？</p>
            <ol>
              <li>选几篇笔记提炼观点，或自己写一个灵感。</li>
              <li>新建数据集放入资料，新建方法选择要使用的工具。在卡片中选择「关联输入」，也可拖线连接输出与输入。</li>
              <li>点连线写下卡片如何衔接。用「新建结果」填写希望得到的内容，点右上角「运行」，Agent 会读取画布上全部卡片并把答复写进结果卡。</li>
            </ol>
          </div>
      </aside>}
      {action && <MethodLibraryDialog key={action} initialTemplateId={initialTemplateId} action={action} current={current} library={library} write={write} createTravel={createTravelBoard} close={()=>setAction(undefined)}/>}
      {nodeGroup && <CanvasNodeGroup add={addNode} close={()=>setNodeGroup(false)}/>}
      {importing && <MethodImportDialog notes={library.notes.filter(n=>!n.archivedAt)} close={()=>setImporting(false)} apply={importFragment}/>}
      {picker && <InspirationPicker notes={library.notes.filter(n => !n.archivedAt)} placed={placed}
        manual={picker === "manual"} add={addCards} close={() => setPicker(null)}/>}
    </section>
  );
}
