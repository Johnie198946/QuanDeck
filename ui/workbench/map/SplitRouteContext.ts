import {createContext} from 'react';
import type {GoogleNotePoint,GoogleNoteRoute} from '../../../src/integration/desktop';

export const SplitRouteContext=createContext<{
  openMap:(route:GoogleNoteRoute,stop:number)=>void;
  openPlace:(place:GoogleNotePoint,route:GoogleNoteRoute,stop:number)=>void;
}|undefined>(undefined);
