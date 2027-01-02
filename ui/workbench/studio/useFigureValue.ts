import {useRef,useState} from 'react';

// Navigation and an unsent reminder live only as long as this reader. Keep
// them per turn so comparing two revisions never borrows the other's place.
type Place={
  source:boolean;
  item:number;
  series:number;
  trial:number;
  all:boolean;
  version:'diff'|'before'|'after';
  reminder:string|undefined;
};

export function useFigureMemory(turn?:string){
  const pages=useRef(new Map<string,Partial<Place>>());
  if(!turn)return;
  return {
    read:()=>pages.current.get(turn),
    keep:(next:Partial<Place>)=>pages.current.set(turn,{...pages.current.get(turn),...next}),
  };
}

export type FigureMemory=ReturnType<typeof useFigureMemory>;

export function useFigureValue<K extends keyof Place>(memory:FigureMemory,key:K,initial:Place[K]){
  const [value,set]=useState<Place[K]>(()=>memory?.read()?.[key]??initial);
  return [value,(v:Place[K])=>{set(v);memory?.keep({[key]:v})}] as const;
}
