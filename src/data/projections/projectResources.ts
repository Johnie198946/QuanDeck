import {collectionCopy} from '../collectionCopy';
import type {ProjectCollectionIndex} from '../projectCollectionIndex';
import type {ProjectCollectionItem} from './projectSpaceCollection';
import type {projectWriting} from './projectWriting';
import type {ProjectResult} from './projectDeliverables';

export type ResourceFilter='all'|'unfiled'|'materials'|'notes'|'results';
type Document=ReturnType<typeof projectWriting>[number];
type Resource={
  key:string; title:string; at:string; search:string;
} & (
  {kind:'materials'; item:ProjectCollectionItem; folders:string[]; tags:string[]} |
  {kind:'notes'; document:Document} |
  {kind:'results'; result:ProjectResult}
);
const keywords=(...tokens:(string|undefined)[])=>tokens.filter(Boolean).join(' ').toLocaleLowerCase();

/** An index of references, never a second copy of a file or document.
 * Match the collection's 待归档 rule: tags and folders are independent. */
export function projectResources(items:ProjectCollectionItem[],index:ProjectCollectionIndex,documents:Document[],results:ProjectResult[]){
  const foldersByItem=new Map<string,string[]>();
  for(const folder of index.folders)for(const id of folder.itemIds){
    const names=foldersByItem.get(id)??[];
    names.push(folder.name);
    foldersByItem.set(id,names);
  }
  const labels=new Map(index.tags.map(tag=>[tag.id,tag.name]));
  const rows:Resource[]=[];
  let unfiled=0;
  for(const item of items){
    const title=collectionCopy(item).title||'未命名资料';
    const folders=foldersByItem.get(item.id)??[];
    if(!folders.length)unfiled++;
    const tags=(index.itemTags[item.id]??[]).flatMap(tag=>labels.get(tag)??[]);
    rows.push({kind:'materials',key:'m:'+item.id,item,title,at:item.at,folders,tags,
      search:keywords(title,item.title,item.noteTitle,...folders,...tags,...item.files?.map(f=>f.name)??[])});
  }
  for(const document of documents){
    const {title,at,id,label,sub}=document;
    rows.push({kind:'notes',key:'n:'+id,document,title,at,search:keywords(title,label,sub)});
  }
  for(const result of results){
    const {title,at,id,taskTitle,status,version,fileNames}=result;
    rows.push({kind:'results',key:'r:'+id,result,title,at,search:keywords(title,taskTitle,status,version,...fileNames??[])});
  }
  rows.sort((a,b)=>(Date.parse(b.at)||0)-(Date.parse(a.at)||0)||a.key.localeCompare(b.key));
  const counts={all:rows.length,materials:items.length,unfiled,notes:documents.length,results:results.length};
  return {counts,rows};
}
export type ResourceIndex=ReturnType<typeof projectResources>;

export function filterResources(index:ResourceIndex,filter:ResourceFilter,query:string){
  const term=query.trim().toLocaleLowerCase();
  return index.rows.filter(row=>(filter==='all'||filter===row.kind||
    filter==='unfiled'&&row.kind==='materials'&&!row.folders.length)&&(!term||row.search.includes(term)));
}
