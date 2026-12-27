import type {DesktopHost} from '../integration/desktop';
import type {WorkdeckDataSource} from '../data/repository';
import type {Snapshot} from '../data/types';
import {settingLabels,type SettingsSection,type Proposal,type Setting} from '../data/chat/catalog';
import {displaySetting,type SettingsView} from '../data/chat/settings';
import {readPreferences,saveReviewedPreferences,type Preferences} from './preferences';
import {configuredAgentOptions,getConfiguredAgents} from '../integration/configuredAgents';

const yes=(b?:boolean)=>b?'已开启':'已关闭';
const size=(n:number|null)=>n==null?'未知':(n/1048576).toFixed(1)+' MiB';
type Context={host?:DesktopHost; snap:Snapshot; api:WorkdeckDataSource};

/** Deliberately project only the settings users can see. Paths, credentials, avatars and connection records stay in their own controls. */
export async function readSettings({host,snap:before,api}:Context,sections:SettingsSection[]):Promise<SettingsView>{
  const snap=sections.includes('agents')?await api.load():before;
  const p=readPreferences();
  const agents=configuredAgentOptions(snap.agents,getConfiguredAgents()).map(({id,name})=>({id,name}));
  const view:SettingsView={values:{
    name:p.name,compact:p.compact,reduceMotion:p.reduceMotion,logDensity:p.logDensity,
    notifications:p.notifications,alertImportant:p.alertImportant!==false,alertExceptions:p.alertExceptions!==false,
    alertStalled:p.alertStalled!==false,defaultAgent:snap.defaultAgent||'',
  },agents,details:{},warnings:[]};
  const {values,details}=view;
  const describe=(...keys:Setting[])=>keys.map(k=>settingLabels[k]+' '+displaySetting(k,values[k]!,view)).join('，')+'。';
  details.profile=describe('name','compact','reduceMotion','logDensity');
  details.notifications=describe('notifications','alertImportant','alertExceptions','alertStalled');
  details.agents=(agents.length?'已添加 '+agents.map(a=>a.name).join('、')+'。'+describe('defaultAgent'):'还没有配置 Agent。');
  details.toolkit='在工具库选择 Agent 安装或测试本机工具，也可设置缺少工具时是否提醒。';
  details.permissions='在工具授权中核对请求、选择审批方式或管理端外摘录。';
  details.library='可在桌面客户端连接本地 Markdown 知识库。';
  details.maps='在地图服务中配置 Google 地图和路线插画。';
  details.data='可管理项目历史、导出项目和笔记，或在桌面端备份、恢复工作区。';
  async function check(section:SettingsSection,fn:()=>Promise<void>){
    if(!host||!sections.includes(section))return;
    try{await fn()}catch{view.warnings.push('暂时未能读取部分本机设置，请在设置面板重试。')}
  }
  await Promise.all([
    check('agents',async()=>{
      if(!host?.getCodexBrowserMode)return;
      values.browser=await host.getCodexBrowserMode();
      details.agents+=describe('browser');
    }),
    check('library',async()=>{
      const state=await host?.markdownVault?.('status');
      if(!state)return;
      if(state.connected)values.automatic=!!state.automatic;
      details.library=state.connected?'本地知识库已连接，'+(state.scanning?'正在索引。':'已索引 '+(state.count??0)+' 篇笔记。')+describe('automatic'):'本地知识库尚未连接。';
    }),
    check('maps',async()=>{
      const [map,art]=await Promise.all([host?.googleMapsStatus?.(),host?.atlasArtStatus?.()]);
      if(map)details.maps='Google 地图'+(map.configured?'已配置'+(map.automatic===undefined?'':'，自动加载'+yes(map.automatic)):'未配置')+'。';
      if(art)details.maps+='路线插画使用'+(art.enabled?'AI 插画。':'地形绘图。');
    }),
    check('permissions',async()=>{
      const rows=await host?.getAgentApprovalSettings?.();
      const labels={ai:'AI 决策',full:'完全放开',manual:'人工逐次审批'};
      if(rows?.length)details.permissions=rows.map(r=>r.tool+' '+(r.inheritsSource?'对话沿用源端设置':labels[r.mode])).join('，')+'。'+details.permissions;
    }),
    check('data',async()=>{
      const s=await host?.storageFootprint?.();
      if(s)details.data='本地数据 '+size(s.localBytes)+'，缓存 '+size(s.cacheBytes)+'，可用空间 '+size(s.availableBytes)+'。'+details.data;
    }),
  ]);
  return view;
}
const prefKeys=['compact','reduceMotion','logDensity','name','notifications','alertImportant','alertExceptions','alertStalled'] as const;
type Pref=typeof prefKeys[number];
export function proposalGroup(change:Proposal){return prefKeys.some(k=>k===change.key)?'preferences':change.key}
export async function commitSettings(ctx:Context,changes:Proposal[]){
  if(!changes.length||new Set(changes.map(proposalGroup)).size!==1)throw Error('请分别核对不同类别的设置。');
  const {host,api}=ctx;
  const first=changes[0],next=first.after;
  const current=await readSettings(ctx,first.key==='automatic'?['library']:first.key==='defaultAgent'||first.key==='browser'?['agents']:[]);
  if(changes.some(c=>current.values[c.key]!==c.before))throw Error('设置已经变更，请重新核对。');
  if(first.key==='browser'){
    if(!host?.setCodexBrowserMode||!['auto','ego-lite'].includes(String(next)))throw Error('请在桌面客户端调整浏览器。');
    await host.setCodexBrowserMode(next as 'auto'|'ego-lite');
    if(await host.getCodexBrowserMode?.()!==next)throw Error('浏览器设置还未核实，请在 Agent 管理中检查。');
  }else if(first.key==='automatic'){
    if(typeof next!=='boolean'||!(await host?.markdownVault?.('status'))?.connected)throw Error('请先连接知识库。');
    const saved=await host!.markdownVault!('automatic',next);
    if(!saved.connected||saved.automatic!==next)throw Error('请检查知识库连接状态。');
  }else if(first.key==='defaultAgent'){
    if(typeof next!=='string'||!current.agents.some(a=>a.id===next))throw Error('该 Agent 已不在列表中。');
    await api.setDefaultAgent(next);
    if((await api.load()).defaultAgent!==next)throw Error('默认 Agent 尚未核实，请在 Agent 管理中检查。');
  }else{
    const p=readPreferences(),patch:Partial<Preferences>={},expected:Partial<Preferences>={};
    for(const c of changes){
      const key=c.key as Pref;
      if(!prefKeys.includes(key)||(key==='logDensity'?!['brief','standard','detailed'].includes(String(c.after)):
        key==='name'?typeof c.after!=='string'||!c.after.trim()||c.after.length>40:typeof c.after!=='boolean'))throw Error('请核对设置内容。');
      Object.assign(patch,{[key]:c.after});
      Object.assign(expected,{[key]:p[key]});
    }
    await saveReviewedPreferences(patch,expected);
  }
}
