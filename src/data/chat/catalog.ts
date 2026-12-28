import type {WorkspaceTarget} from '../workspaceQuestion';
import type {ChatChannel} from './channels';

/** Both Settings and Chat enumerate the same sections. No native method names cross the model boundary. */
export const settingsSections = [
  {id:'profile', label:'个人资料',icon:'user'},
  {id:'agents', label:'Agent 管理',icon:'box'},
  {id:'toolkit', label:'工具库',icon:'grid'},
  {id:'permissions', label:'工具授权',icon:'lock'},
  {id:'library', label:'本地知识库',icon:'bookmark'},
  {id:'maps', label:'地图服务',icon:'map'},
  {id:'notifications', label:'提醒',icon:'bell'},
  {id:'data', label:'数据管理',icon:'folder'},
] as const;
export type SettingsSection=typeof settingsSections[number]['id'];
export const settingLabels={
  name:'显示名称',notifications:'桌面提醒',alertImportant:'需要回复或授权',alertExceptions:'执行异常与切换',
  alertStalled:'执行久未更新',reduceMotion:'减弱动态效果',compact:'紧凑布局',logDensity:'日志详细程度',
  browser:'Codex 任务浏览器',defaultAgent:'默认 Agent',automatic:'知识库自动保存任务成果',
} as const;
export type Setting=keyof typeof settingLabels;
export type SettingValue=string|boolean;
export type Configuration=Partial<Record<Setting,SettingValue>>;
export type Area='home'|'notes'|'projects'|'settings'|'ideas'|'monitor'|'search';
export const toolLabels={
  home:'首页',schedule:'我的日程',addSchedule:'新建待办',editSchedule:'编辑日程',finishSchedule:'完成待办',undoSchedule:'重开待办',tasks:'任务管理',board:'任务看板',gantt:'甘特图',
  outcomes:'成果库',recap:'昨日总结',reports:'工作汇报',monitor:'帮你盯',search:'帮你找',ideas:'帮你想',
  notes:'笔记库',experiences:'经验目录',deleteNote:'删除笔记',viewNote:'打开笔记',note:'新建笔记',append:'追加到笔记',rename:'修改笔记标题',star:'收藏笔记',unstar:'取消收藏',
  collect:'收藏到项目',card:'一句话成卡',flights:'找航班',travel:'规划旅行',tripDates:'调整旅行条件',tripIdea:'加入想去',
  projects:'我的项目',project:'新建项目',editProject:'项目设置',memory:'项目记忆',discussion:'项目对话',
  materials:'资料收藏',planning:'任务计划',outcome:'成果笔记',pin:'固定项目',unpin:'取消固定',
  task:'新建任务',taskDetail:'任务详情',scheduleTask:'任务排期',dispatch:'派给 Agent',progress:'写进展',inbox:'收件箱',
  ...Object.fromEntries(settingsSections.map(s=>[s.id,s.label])) as Record<SettingsSection,string>,
} as const;
export type Tool=keyof typeof toolLabels;
export const toolGroups: {label:string; tools:Tool[]}[]=[
  {label:'首页',tools:['home','schedule','addSchedule','tasks','board','gantt','outcomes','recap','reports']},
  {label:'帮你记',tools:['notes','experiences','viewNote','note','append','rename','deleteNote','star','unstar','collect','card','flights','travel','tripDates','tripIdea']},
  {label:'项目管理',tools:['projects','project','editProject','memory','discussion','materials','planning','outcome','pin','unpin','task','taskDetail','scheduleTask','dispatch','progress','inbox']},
  {label:'更多',tools:['editSchedule','finishSchedule','undoSchedule','ideas','monitor','search']},
  {label:'设置',tools:settingsSections.map(s=>s.id)},
];
export function isSection(tool:Tool):tool is SettingsSection{return settingsSections.some(s=>s.id===tool)}
// The original message keeps only the retry constraints. Retrieved records stay in memory.
export type WorkspaceScope={localOnly:boolean;parent?:string};
export type Origin={noteId?:string;projectId?:string;taskId?:string;itemId?:string;agentConnectionId?:string;section?:SettingsSection};
export type Target=WorkspaceTarget|{page:'settings';section:SettingsSection}|({page:'tool'}&ToolCall);
export type ToolCall={
  tool:Tool; format?:import('../travelStudio').Studio['format']; text?:string; title?:string; projectId?:string; taskId?:string; itemId?:string; noteId?:string;plan?:Pick<import('../projectPlanning').PlannedTask,'start'|'end'|'priority'|'milestone'>;
  ownerName?:string;deadline?:string;date?:string;returnDate?:string;time?:string;minutes?:number;entryKey?:string;reportDraft?:string;expectedRevision?:number;period?:import('../workReport').ReportPeriod;
};
export type Proposal={key:Setting;before:SettingValue;after:SettingValue;previous?:string;display?:string};
export const sourceTypes={
  note:'笔记',annotation:'批注',checklist:'列表项',activity:'执行状态',shelf:'日程成果',answer:'问答',revision:'修订',clip:'收藏',trip:'行程',place:'旅行资料',chat:'项目对话',project:'项目',
  task:'任务',progress:'进展',decision:'决定',delivery:'成果',review:'验收',plan:'计划',file:'附件',memory:'经验',
  agenda:'日程',report:'工作汇报',idea:'灵感',alert:'提醒',inbox:'收件箱',vault:'知识库',settings:'设置',
} as const;
export type SourceKind=keyof typeof sourceTypes;
export type Source={
  id:string; kind:SourceKind; title:string; body:string; date:string; target:Target;
  project?:string; projectName?:string; note?:string; revision?:number; status?:string; statusLabel?:string; travel?:boolean;
  destination?:boolean; region?:string; eventTime?:number; due?:string;
  venueGroup?:string; addressUnclear?:boolean;
  itinerary?:{days:number;filled:number;booked:number;items:number;destination?:string;dated:boolean;upcoming?:boolean};
  visit?:{day:number;start?:string;minutes?:number;booked:boolean;gap?:number};
  fileId?:string; fileOwner?:'note'|'task'|'project'|'output'; outputId?:string;
};
export type Citation=Omit<Source,'body'> & {excerpt:string};
export type ReadKind='briefing'|'summary'|'reference'|'travel'|'management'|'notes'|'tasks'|'projects'|'agenda'|'history'|'ideas'|'monitor'|'settings'|'overview'|'search'|'general'|'checklist'|'annotations'|'files'|'results'|'memory'|'collection'|'discussions'|'vault';
export type Period={start:string;end:string};
export type Query={kind:ReadKind;channel?:ChatChannel;parts?:Query[];text:string;period?:Period;term?:string;status?:'open'|'done'|'running';missingProject?:string;taskId?:string;itemId?:string;projectIds?:string[];notes?:string[];focus?:string[]};
export type Reading={query:Query;parts?:Reading[];matches:Citation[];total:number;summary:string;warnings:string[]};
export type ChatReply={methodPlan?:import('../requestMethods').MethodPlan;requested?:ToolCall;providerRequestId?:string;answer:string;citations:Citation[];total:number;calls:ToolCall[];changes:Proposal[];query?:Query;warnings:string[];provider?:string;issue?:string;offset?:number};
export type ChatTurn={id:string;question:string;reply?:ChatReply;stopped?:boolean;error?:string;origin?:Origin;confirmation?:{label:string;target?:Target};completed?:Tool[];review?:Record<string,string>};
