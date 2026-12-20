import type {StudioProgress,StudioResult,StudioTurn} from './travelStudio';

// Ideas have no pending route or price review. They can be used as soon as
// the full reply is bound to the turn, even while map pins are being checked.
export function placePreview(event:StudioProgress,turn:StudioTurn,noteId:string,revision:number):StudioResult|undefined{
  const result=event.preview;
  const ready=turn.mode==='ideas'?event.stage==='checking':
    ['explore','consult','plan'].includes(turn.mode)&&['photos','supplement'].includes(event.stage);
  if(!result||!ready||
    result.noteId!==noteId||result.requestId!==turn.id||result.mode!==turn.mode||result.revision!==revision||
    !result.sourceIds?.includes(noteId+'@'+revision)||!result.shape?.places?.length||!result.shape.profiles?.length)return;
  const {shape}=result;
  const profiles=shape.profiles.map(({candidates:_,...p})=>({...p,photos:event.stage==='supplement'?p.photos:[]}));
  if(turn.mode==='ideas'){
    const places:typeof shape.places=shape.places.map(([id,name,region,kind,description,refs,local,x,y])=>
      [id,name,region,kind,description,refs,local,x,y,'','']);
    return {...result,raw:'',shape:{...shape,places,profiles,document:'',days:[],legs:[],flights:[],tables:[]}};
  }
  const ground=result.ground&&{...result.ground};
  if(ground&&'tickets' in ground)delete ground.tickets;
  if(turn.mode==='plan'){
    if(!result.review||!shape.days.length)return;
    return {...result,raw:'',ground,shape:{...shape,profiles}};
  }
  return {...result,raw:'',ground,shape:{...shape,profiles,document:'',days:[],legs:[],flights:[],tables:[]}};
}
