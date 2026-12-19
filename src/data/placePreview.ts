import type {StudioProgress,StudioResult,StudioTurn} from './travelStudio';

// A validated set of candidates can be used while the same request is still
// collecting albums. The photos stage follows route review and price checks.
// Earlier, provisional timetables and unprobed photo URLs are never actionable.
export function placePreview(event:StudioProgress,turn:StudioTurn,noteId:string,revision:number):StudioResult|undefined{
  const result=event.preview;
  if(!result||!['explore','consult','plan'].includes(turn.mode)||!['photos','supplement'].includes(event.stage)||
    result.noteId!==noteId||result.requestId!==turn.id||result.mode!==turn.mode||result.revision!==revision||
    !result.sourceIds?.includes(noteId+'@'+revision)||!result.shape?.places?.length||!result.shape.profiles?.length)return;
  const {shape}=result;
  const profiles=shape.profiles.map(({candidates:_,...p})=>({...p,photos:event.stage==='supplement'?p.photos:[]}));
  const ground=result.ground&&{...result.ground};
  if(ground&&'tickets' in ground)delete ground.tickets;
  if(turn.mode==='plan'){
    if(!result.review||!shape.days.length)return;
    return {...result,raw:'',ground,shape:{...shape,profiles}};
  }
  return {...result,raw:'',ground,shape:{...shape,profiles,document:'',days:[],legs:[],flights:[],tables:[]}};
}
