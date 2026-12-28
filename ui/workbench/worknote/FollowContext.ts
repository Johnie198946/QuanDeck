import {createContext,useContext} from 'react';
import type {WorkQuote} from '../../../src/data/workNote';
import type {Paper} from '../../../src/data/workPaper';
import type {FollowStart} from './FollowSetup';

export type OpenStart=FollowStart&{quote?:WorkQuote;blocks?:Paper['blocks']};
export type Controls={start:(seed?:OpenStart)=>void;manage:()=>void;disabled:boolean};
const Context=createContext<Controls|undefined>(undefined);
export const FollowContext=Context.Provider;
export const useFollowing=()=>useContext(Context);
