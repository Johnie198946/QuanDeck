export const collectionIcons=['folder','bookmark','train','bed','map','utensils','ticket','camera','star','flag','pin','tag'] as const;
export const tagColors=['gray','blue','green','amber','plum'] as const;
export type CollectionIcon=typeof collectionIcons[number];
export type TagColor=typeof tagColors[number];

interface NamedCollectionEntry {id:string;name:string;icon:CollectionIcon}
export interface CollectionFolder extends NamedCollectionEntry {itemIds:string[];tagIds:string[]}
export interface CollectionTag extends NamedCollectionEntry {color:TagColor}
export interface ProjectCollectionIndex {
  folders:CollectionFolder[];
  tags:CollectionTag[];
  itemTags:Record<string,string[]>;
}
export const emptyCollectionIndex=():ProjectCollectionIndex=>({folders:[],tags:[],itemTags:{}});

export function isProjectCollectionIndex(value:unknown):value is ProjectCollectionIndex {
  if(!value || typeof value!=='object')return false;
  const index=value as ProjectCollectionIndex;
  const strings=(values:unknown)=>Array.isArray(values)&&values.every(value=>typeof value==='string');
  const named=(row:NamedCollectionEntry)=>!!row && typeof row.id==='string' && !!row.id && typeof row.name==='string' && collectionIcons.includes(row.icon);
  return Array.isArray(index.folders) && index.folders.every(folder=>named(folder)&&strings(folder.itemIds)&&strings(folder.tagIds)) &&
    Array.isArray(index.tags) && index.tags.every(tag=>named(tag)&&tagColors.includes(tag.color)) &&
    !!index.itemTags && typeof index.itemTags==='object' && !Array.isArray(index.itemTags) && Object.values(index.itemTags).every(strings);
}

/** Apply only the user's membership edits to the latest CAS version. */
export function mergeMembership(current:string[],before:string[],after:string[]) {
  const removed=new Set(before.filter(id=>!after.includes(id)));
  const added=after.filter(id=>!before.includes(id));
  return [...new Set([...current.filter(id=>!removed.has(id)),...added])];
}
