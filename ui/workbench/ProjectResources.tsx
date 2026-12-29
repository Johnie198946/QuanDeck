import {DiscussionContext} from './projectDiscussion';
import {useContext,useState} from 'react';
import {Icon} from '../../src/components/ui/Icon';
import type {KnowledgeNote} from '../../src/data/knowledgeNotes';
import type {Snapshot} from '../../src/data/types';
import type {ProjectCollectionIndex} from '../../src/data/projectCollectionIndex';
import type {ProjectResult} from '../../src/data/projections/projectDeliverables';
import {filterResources,type ResourceFilter,type ResourceIndex} from '../../src/data/projections/projectResources';
import {ProjectLibrary} from './ProjectLibrary';
import {resultCaption} from './ProjectDeliveryPanel';
import {CollectionOrganizer,type OrganizerPanel} from './ProjectCollectionOrganizer';
import {collectionSourceLabels,type ProjectCollectionItem} from './projectSpaceCollectionData';
import {NewCollectionRecord} from './ProjectSpaceCollection';
import './project-resources.css';

const categories={all:'全部',materials:'项目资料',notes:'关联笔记',results:'交付与成果',unfiled:'待归档'};
type Row=ResourceIndex['rows'][number];
export type ResourceView={filter:ResourceFilter;query:string;limit:number};
export const resourceView=(filter:ResourceFilter='all'):ResourceView=>({filter,query:'',limit:40});

function byline(row:Row){
  if(row.kind==='materials'){
    const {item,folders,tags}=row;
    return [item.projectFile?'项目原件':collectionSourceLabels[item.source],item.noteTitle,
      folders.join('、')||'待归档',...tags.map(t=>'#'+t)];
  }
  if(row.kind==='notes')return [row.document.label,row.document.sub,row.document.pending&&'待采纳'];
  const result=row.result;
  return [resultCaption(result),result.taskTitle!==result.title&&result.taskTitle,result.fileNames?.join('、')];
}

type Props={
  snapshot:Snapshot; notes:KnowledgeNote[]; items:ProjectCollectionItem[]; index:ProjectCollectionIndex;
  directory:ResourceIndex; trip:boolean; view:ResourceView; change:(view:ResourceView)=>void;
  read:(id:string)=>void; show:(row:ProjectResult)=>void; guide:()=>void; collection:(id?:string)=>void;
};
export function ProjectResources({snapshot,notes,items,index,directory,trip,view,change,read,show,guide,collection}:Props){
  const discussion=useContext(DiscussionContext);
  const [panel,organize]=useState<OrganizerPanel>();
  const [upload,add]=useState(false);
  const [receipt,report]=useState('');
  const {filter,query,limit}=view;
  const matches=filterResources(directory,filter,query);
  const visible=matches.slice(0,limit);
  const filtered=!!query.trim();
  const select=(filter:ResourceFilter)=>{change({...resourceView(filter),query});report('');};
  const open=(row:Row)=>row.kind==='materials'?collection(row.item.id):row.kind==='notes'?read(row.document.id):show(row.result);
  const empty=filtered?'没有匹配的资料、笔记或成果。':{
    all:'上传文件，或在「资料收藏」中添加链接和摘录。',
    materials:'在这里上传原件，也可以从项目对话和笔记中收藏资料。',
    unfiled:'没有待归档的资料。',notes:'在帮你记里选择这个项目，笔记就会出现在这里。',
    results:'任务交付、已确认的回复和成果笔记会出现在这里。',
  }[filter];
  return <div className="qpr" aria-label="项目资料目录">
    <header>
      <h1>资料与成果</h1>
      <button type="button" onClick={()=>collection()} title="管理收藏夹、标签和资料"><Icon name="bookmark" size={16}/>资料收藏</button>
      <button type="button" onClick={guide}><Icon name={trip?'map':'list-bullets'} size={16}/>{trip?'行程攻略':'成果笔记'}</button>
      <button type="button" className="qr-primary-action" onClick={()=>add(true)}><Icon name="plus" size={15}/>上传文件</button>
    </header>
    <div className="qpr-tools">
      <div role="group" aria-label="按来源筛选">
        {(Object.keys(categories) as ResourceFilter[]).map(key=><button type="button" key={key}
          aria-pressed={filter===key} aria-label={categories[key]} onClick={()=>select(key)}>
          {categories[key]}<small>{directory.counts[key]}</small>
        </button>)}
      </div>
      <label><Icon name="search" size={16}/><input type="search" aria-label="搜索资料与成果" placeholder="标题、文件名、收藏夹或标签"
        value={query} onChange={e=>change({...view,query:e.target.value,limit:40})}/></label>
    </div>
    {(filter==='unfiled'||filter==='materials')&&<div className="qpr-file">
      <span>{filter==='unfiled'?'尚未放进收藏夹的资料。归档后，原件和引用都会保留。':'按主题建收藏夹，按用途打标签。'}</span>
      <button type="button" onClick={()=>organize({mode:'folder'})}><Icon name="plus" size={14}/>新建收藏夹</button>
      <button type="button" onClick={()=>organize({mode:'tags'})}>管理标签</button>
    </div>}
    {receipt&&<p role="status">{receipt}</p>}
    {!visible.length?<div className="qpr-empty"><p>{empty}</p>
      {filtered&&<button type="button" onClick={()=>change(resourceView(filter))}>清空搜索</button>}</div>:
      filter==='notes'?<ProjectLibrary documents={visible.flatMap(row=>row.kind==='notes'?[row.document]:[])} notes={notes} open={read}/>:
      <ul aria-label="资料与成果列表">{visible.map(row=>{
        const label=row.kind==='materials'?'打开资料 ':row.kind==='notes'?'打开项目文档 ':'查看成果 ';
        const when=Date.parse(row.at);
        const item=row.kind==='materials'?row.item:undefined;
        return <li key={row.key}>
          <button type="button" className="qpr-read" aria-label={label+row.title} title={row.title} onClick={()=>open(row)}>
            <Icon name={item?'bookmark':row.kind==='notes'?'document':'check-circle'} size={18}/>
            <span><strong>{row.title}</strong><small>{byline(row).filter(Boolean).join(' · ')}</small></span>
            {Number.isFinite(when)&&<time dateTime={row.at}>{new Date(when).toLocaleDateString('zh-CN',{timeZone:snapshot.project.timeZone||'Asia/Shanghai'})}</time>}
          </button>
          {discussion&&<button type="button" className="qdt-ask-source" aria-label={'问这份资料 '+row.title} title="问这份资料" onClick={()=>discussion.select({resourceKey:row.key})}>
            <Icon name="message" size={16}/><span>问一问</span>
          </button>}
          {item?<button type="button" aria-label={'整理资料 '+row.title} onClick={()=>organize(index.folders.length||index.tags.length?
            {mode:'file',item}:{mode:'folder',initialItem:item})}><Icon name="folder" size={15}/>整理</button>:
            <button type="button" onClick={()=>open(row)} aria-label={label+row.title+'详情'}>打开<Icon name="chevron-right" size={14}/></button>}
        </li>;
      })}</ul>}
    {matches.length>limit&&<button type="button" className="qdesk-link" onClick={()=>change({...view,limit:limit+40})}>再看 {Math.min(40,matches.length-limit)} 项</button>}
    {panel&&<CollectionOrganizer key={panel.mode} panel={panel} setPanel={organize} items={items} index={index} project={snapshot.project}/>}
    {upload&&<NewCollectionRecord snapshot={snapshot} mode="file" onClose={()=>add(false)} onSaved={(ids=[],total=ids.length)=>{
      add(false);change(resourceView('materials'));
      const added=ids.filter(id=>!items.some(item=>item.id===id)).length;
      report([added>0&&'已添加 '+added+' 份资料',total>added&&'已复用 '+(total-added)+' 份原件'].filter(Boolean).join(' · '));
    }}/>}
  </div>;
}
