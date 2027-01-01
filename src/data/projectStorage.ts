import type { Agent, CommandResult, Snapshot, TaskDraft } from './types';
import { dateInZone, timeInZone } from './timeline';
import { MAX_ATTACHMENT_BYTES, MAX_TASK_ATTACHMENTS } from './taskAttachments';

export const LOCAL_PROJECTS_KEY = 'quandeck.projects.v1';
export interface ProjectFileInput { name: string; type: string; bytes: ArrayBuffer }
export interface ProjectSetup {
  /** One manually entered task, without an approved plan or an agent assignment. */
  intake?:'quick';
  firstTaskMaterials?:{preparation?:import('./taskPreparation').PreparedMaterials;files:ProjectFileInput[];noteFiles:import('./taskExcerpts').TaskNoteFile[]};
  origin?:import('./projectOrigins').CreationQuote;
  backgroundParts?:{context:string;supplement:string};
  requestId: string;
  background?: string;
  understanding?: import('./projectUnderstanding').ProjectUnderstanding;
  tasks: TaskDraft[];
  files?: ProjectFileInput[];
}
export interface ProjectInput { name: string; goalSource?: 'selection'|'human'; expectedGoalRevision?: number; outcomeNoteTemplate?: Snapshot['project']['outcomeNoteTemplate']; requestId?: string; description?: string; color?: string; workspacePath?: string; deadline?: string; ownerName?: string; setup?: ProjectSetup }
export interface ProjectCreateResult extends CommandResult {
  projectId?: string;
  conflictingProject?: {id: string; name: string};
}

function validateProjectFiles(files: ProjectFileInput[]) {
  if (!Array.isArray(files) || files.length > MAX_TASK_ATTACHMENTS || files.some(file => !file || typeof file.name !== 'string' || typeof file.type !== 'string' ||
    file.name.length > 255 || !file.name.trim() || /[\0\r\n]/.test(file.name) || file.type.length > 255 ||
    !(file.bytes instanceof ArrayBuffer) || file.bytes.byteLength > MAX_ATTACHMENT_BYTES) ||
    files.reduce((total,file)=>total+file.bytes.byteLength,0) > 50*1024*1024) throw Error('项目附件最多 20 件，每件最多 25 MB，合计最多 50 MB');
}

async function sha256(bytes: ArrayBuffer) {
  return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),byte=>byte.toString(16).padStart(2,'0')).join('');
}

export async function projectCreationFingerprint(input: ProjectInput) {
  const files = input.setup?.files ?? [];
  const first=input.setup?.firstTaskMaterials;
  if(first!==undefined&&(!first||input.setup?.intake!=='quick'||input.setup.tasks.length!==1||!Array.isArray(first.files)||!Array.isArray(first.noteFiles)||first.noteFiles.length>MAX_TASK_ATTACHMENTS))
    throw Error('请先填写第一项任务再添加素材。');
  validateProjectFiles(files);
  if(first)validateProjectFiles(first.files);
  if(first&&(first.files.length+first.noteFiles.length>MAX_TASK_ATTACHMENTS||first.noteFiles.some(row=>
    !row?.file||!Number.isSafeInteger(row.file.size)||row.file.size<0||row.file.size>MAX_ATTACHMENT_BYTES)||
    first.noteFiles.reduce((n,row)=>n+row.file.size,0)+first.files.reduce((n,f)=>n+f.bytes.byteLength,0)>50*1024*1024))
    throw Error('首项任务附件最多 20 件，每件最多 25 MB，合计最多 50 MB。');
  const fingerprint=async(file:ProjectFileInput)=>({name:file.name,type:file.type,hash:await sha256(file.bytes)});
  const content = {
    name: input.name.trim(), ...(input.goalSource && {goalSource:input.goalSource}), outcomeNoteTemplate: input.outcomeNoteTemplate, description: input.description?.trim() || '', owner: input.ownerName?.trim() || '',
    deadline: input.deadline || '', color: input.color || '#075AF2', workspacePath: input.workspacePath || '',
    intake:input.setup?.intake,origin:input.setup?.origin,backgroundParts:input.setup?.backgroundParts,
    hasSetup: !!input.setup, background: input.setup?.background?.trim() || '', tasks: input.setup?.tasks ?? [], understanding: input.setup?.understanding,
    files: await Promise.all(files.map(fingerprint)),
    ...(first&&{firstTaskMaterials:{preparation:first.preparation,noteFiles:first.noteFiles,files:await Promise.all(first.files.map(fingerprint))}}),
  };
  const sorted = JSON.stringify(content,(_key,value)=>value && typeof value === 'object' && !Array.isArray(value)
    ? Object.fromEntries(Object.keys(value).sort().map(key=>[key,value[key]])) : value);
  return sha256(new TextEncoder().encode(sorted).buffer);
}
export interface ProjectLibrary {
  schema: 1; activeProjectId: string | null; projects: Record<string, Snapshot>;
  agents: Agent[]; defaultAgent: string;
}
export function freshLibrary(): ProjectLibrary {
  return { schema: 1, activeProjectId: null, projects: {}, agents: [], defaultAgent: '' };
}
export function createEmptySnapshot(project: Snapshot['project'] = { id: '', name: '' }): Snapshot {
  const timeZone = project.timeZone ?? Intl.DateTimeFormat().resolvedOptions().timeZone ?? 'Asia/Shanghai';
  const date = dateInZone(Date.now(), timeZone);
  const now = timeInZone(Date.now(), timeZone);
  return { version: 1, date, now,
    dateLabel: new Intl.DateTimeFormat('zh-CN', { timeZone, month: 'long', day: 'numeric', weekday: 'short' }).format(new Date()),
    project: { ...project, timeZone }, journal: { title: '项目任务', summary: '', blocks: [] },
    tasks: {}, sessions: {}, agents: [], defaultAgent: '', autoJournal: true, plans: [], activity: [], recent: [],
    stats: { collabMinutes: 0, wallMinutes: 0, tokens: 0, sessions: 0 }, lastSync: now,
    orchestrations: {}, ideaPlans: {}, outputs: {},
  };
}
interface ProjectPartitionStorage {
  readProjectLibrary(): {library: ProjectLibrary; revision:number};
  writeProjectLibraryChanges(input:{metadata:Omit<ProjectLibrary,'projects'>;projectIds:string[];updates:Record<string,string>;removed:string[];expectedRevision:number}):number;
}
const persistedRevisions = new WeakMap<ProjectLibrary,number>();
// The browser store has one serialized value and no partition revision. Keep
// the exact value read, including legacy fields changed by normalization.
const browserContents = new WeakMap<ProjectLibrary, string | null>();
const partitionStorage = () => {
  const storage=globalThis.localStorage as (Storage & Partial<ProjectPartitionStorage>) | undefined;
  return typeof storage?.readProjectLibrary==='function'&&typeof storage.writeProjectLibraryChanges==='function'?storage as Storage & ProjectPartitionStorage:undefined;
};
export function readProjectLibrary(): ProjectLibrary {
  const partitions=partitionStorage();
  const loaded=partitions?.readProjectLibrary();
  const raw=loaded?undefined:globalThis.localStorage?.getItem(LOCAL_PROJECTS_KEY);
  let value:ProjectLibrary;
  try { value=loaded?.library??(raw?JSON.parse(raw):freshLibrary()); } catch { throw new Error('项目数据无法读取，请保留本地数据并从备份恢复。'); }
  if (value.schema !== 1 || !value.projects || !Array.isArray(value.agents)) throw new Error('项目数据版本不受支持，未覆盖原数据。');
  for (const [id, snapshot] of Object.entries(value.projects)) {
    if (snapshot.project?.id !== id || !snapshot.tasks || !snapshot.sessions || !Array.isArray(snapshot.journal?.blocks)) throw new Error('项目记录不完整，未覆盖原数据。');
  }
  if (value.activeProjectId && (!value.projects[value.activeProjectId] || value.projects[value.activeProjectId].project.deletedAt)) value.activeProjectId = Object.keys(value.projects).find(id => !value.projects[id].project.deletedAt) ?? null;
  if(loaded)persistedRevisions.set(value,loaded.revision);
  else browserContents.set(value, raw ?? null);
  return value;
}
export function persistProjectLibrary(library: ProjectLibrary, previous?:ProjectLibrary) {
  if (!globalThis.localStorage) throw new Error('本地存储不可用，无法保存项目。');
  try {
    const partitions=partitionStorage();
    if(partitions){
      const {projects,...metadata}=library;
      const updates=Object.fromEntries(Object.entries(projects).filter(([id,snapshot])=>snapshot!==previous?.projects[id]).map(([id,snapshot])=>[id,JSON.stringify(snapshot)]));
      const removed=Object.keys(previous?.projects??{}).filter(id=>!projects[id]);
      const revision=partitions.writeProjectLibraryChanges({metadata,projectIds:Object.keys(projects),updates,removed,expectedRevision:persistedRevisions.get(previous??library)??0});
      persistedRevisions.set(library,revision);
    }else{
      const next = JSON.stringify(library);
      const expected = browserContents.get(previous ?? library) ?? null;
      if ((globalThis.localStorage.getItem(LOCAL_PROJECTS_KEY) ?? null) !== expected)
        throw new Error('项目目录已被其他连接更新，本次修改未保存。请重新加载后再试。');
      globalThis.localStorage.setItem(LOCAL_PROJECTS_KEY, next);
      browserContents.set(library, next);
    }
  }catch(error){throw new Error(error instanceof Error&&error.message.includes('其他连接')?error.message:'本地存储空间不足或数据校验失败，内容未保存。请先导出备份或重新读取后重试。');}
}
