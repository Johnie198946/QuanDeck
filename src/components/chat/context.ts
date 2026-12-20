import {createContext,useContext} from 'react';
import type {Origin} from '../../data/chat/catalog';

export type ChatLauncher={
  showNote:(origin:Origin)=>()=>void;
  open:(origin?:Origin)=>void;
  ask:(question:string,origin?:Origin)=>void;
};
export const ChatContext=createContext<ChatLauncher|undefined>(undefined);
export const useWorkspaceChat=()=>useContext(ChatContext);
