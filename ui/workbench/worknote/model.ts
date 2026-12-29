import type {Paper} from '../../../src/data/workPaper';
import type {WorkInfo,WorkOffer,WorkScope} from '../../../src/data/workNote';
import type {WorkTarget} from '../../../src/data/projections/workWriting';
import type {StudioTurn} from '../../../src/data/travelStudio';
export {newBlock as block,nameOf as blockName,type WorkOffer as Offer,type WorkQuote as Quote,type WorkBlock as Block,
 type WorkLink,type WorkReference} from '../../../src/data/workNote';
export type {WorkProject as Project} from '../../../src/data/projections/workWriting';

export type Entry={paper:Paper;title:string;time:string;field:string;delivery?:string};
export type Note={
 stamp:()=>string;
 stalePending?:string;
 occurrences:import('../../../src/data/projections/progressTargets').Occurrence[];
 id:string;owner:string;project?:WorkScope;paper:Paper;info:WorkInfo;pending?:WorkOffer;
 undo:Entry[];redo:Entry[];chat:StudioTurn[];tasks:WorkTarget[];locked:boolean;
};
