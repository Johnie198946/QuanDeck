export type MapSyncStatus={
  state:'done'|'signin'|'account'|'claim'|'waiting'|'retry'|'stale'|'key'|'conflict'|'capacity'|'attachment'|'refused';
  pending:number;
  shared?:'waiting'|'accepted'|'duplicate'|'retry'|'conflict'|'refused'|'capacity';
};
export interface OnlineStatus {
  signedIn: boolean;
  agreementRequired: boolean;
  account?: string;
}
export interface OnlineTerms {
  title: string;
  version: string;
  sections: Array<{title:string;clauses:string[]}>;
}
export type MaterialVersion = {id:string; revision:number};
export type MaterialRow = MaterialVersion & {name:string;project:string;size:number;labels?:string;snippet?:string};
export type MaterialContent = {type:'text';text:string;truncated:boolean}|{type:'image'|'video'|'audio';src:string};
export interface Suggestion {title:string;excerpt:string;question?:string}
export type OnlineAction =
  | {op:'status'|'logout'|'terms'|'list'|'syncKey'}
  | {op:'code';phone:string}
  | {op:'login';phone:string;code:string}
  | {op:'accept';version:string;consent:true}
  | {op:'inspiration'|'explore';query:string}
  | {op:'preview';kind:'flight';from:string;to:string;date:string}
  | {op:'preview';kind:'hotel';city:string;date:string;checkout:string}
  | {op:'openPreview';ref:string}
  | ({op:'remove'|'readMaterial'} & MaterialVersion)
  | ({op:'download';projectId:string} & MaterialVersion)
  | {op:'upload';projectId:string;id?:string;revision?:number;labels?:string};
export type OnlineResult = Partial<OnlineStatus> & {
  ok?:boolean;
  canceled?:boolean;
  files?:MaterialRow[];
  material?:MaterialContent;
  terms?:OnlineTerms;
  preview?:{ref:string;summary:string};
  cards?:Suggestion[];
};
