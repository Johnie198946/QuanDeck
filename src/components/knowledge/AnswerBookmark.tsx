import {createContext,useContext} from 'react';
import {Icon} from '../ui/Icon';
import {makeSelection} from '../../data/knowledgeNotes';
import type {IdeaExcerpt} from './AnswerExperienceSelection';

export const AnswerCollection=createContext<((source:IdeaExcerpt)=>void) | null>(null);

export function AnswerBookmark({answerId,text,live=false,compact=false}:{
  answerId:string; text:string; live?:boolean; compact?:boolean;
}) {
  const collect=useContext(AnswerCollection);
  if(!collect || !text.trim())return null;
  const label=live?'收藏当前内容':'收藏回答';
  return <button type="button" title={label} aria-label={label} className="qn-answer-bookmark"
    onClick={()=>collect({answerId,live,whole:true,selection:makeSelection(text,0,text.length)})}>
    <Icon name="bookmark" size={15}/>{!compact && <span>{live?label:'收藏'}</span>}
  </button>;
}
