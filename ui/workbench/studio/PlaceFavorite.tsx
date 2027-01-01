import {favoriteMotion} from './favoriteMotion';
import {setFavorite} from '../../../src/data/studioStore';
import type {StudioPlace} from '../../../src/data/travelStudio';
import {message,useStudio} from './context';

export function Favorite({place,chat=false,search=false,description}:{place:StudioPlace;chat?:boolean;search?:boolean;description?:string}){
  const {note,studio,notify}=useStudio();
  const checked=studio.favorites.includes(place.key);
  const label=checked?'取消想去':'加入想去';
  return <button type="button" className="qds-fave" aria-pressed={checked} aria-describedby={description} title={label+' · '+place.name}
    aria-label={search?label:(chat?'聊天中':'')+(checked?'取消想去 · ':'想去 · ')+place.name}
    onClick={event=>{
      const saved=setFavorite(note.id,place.key,!checked,{place,brief:studio.briefRevision});
      let motion:ReturnType<typeof favoriteMotion>;
      try{motion=favoriteMotion(event.currentTarget,note.id+'|'+place.key,place.name,!checked)}
      catch{/* A missing thumbnail or animation API cannot prevent the save. */}
      void saved.then(()=>motion?.land(),e=>{motion?.stop();notify(message(e),true)});
    }}>
    <svg width="20" height="20" viewBox="0 0 24 24" aria-hidden="true">
      <path d="M20.7 5.9c-2.7-3-6.6-2.1-8.7.8C9.9 3.8 6 2.9 3.3 5.9.2 9.6 3.1 14 6 16.8L12 22l6-5.2c2.9-2.8 5.8-7.2 2.7-10.9Z"
        stroke="currentColor" strokeWidth="1.8" fill={checked?'currentColor':'none'} strokeLinejoin="round"/>
    </svg>
  </button>;
}
