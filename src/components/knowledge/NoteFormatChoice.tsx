import {noteFormats,type NoteFormat} from '../../data/noteFormatting';
import './note-format-choice.css';

export function NoteFormatChoice({value,change,disabled}:{value:NoteFormat;change:(next:NoteFormat)=>void;disabled?:boolean}){
  return <div className="qn-format-choice" data-segment-control="" role="group" aria-label="写入格式">
    {(Object.keys(noteFormats) as NoteFormat[]).map(key=>
      <button key={key} type="button" disabled={disabled} title={noteFormats[key].hint}
        aria-pressed={key===value} onMouseDown={e=>e.preventDefault()} onClick={()=>change(key)}>
        {noteFormats[key].label}
      </button>)}
  </div>;
}

export function ClearFormatGlyph(){
  return <svg aria-hidden="true" width="17" height="17" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
    <path d="M3 5V3.5h12V5M9 3.5v12M6.5 15.5H10m3-3 4 4m0-4-4 4"/>
  </svg>;
}
