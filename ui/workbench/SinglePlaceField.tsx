import {useId,useState} from 'react';
import {createPortal} from 'react-dom';
import {Icon} from '../../src/components/ui/Icon';
import {DialogCloseButton,ModalDialog} from '../../src/components/ui/ModalDialog';
import {destinationArea} from '../../desktop/app/travel-query.mjs';
import {fieldLocation} from '../../src/data/maps/tripWhere';
import type {ReadingPlace} from '../../src/data/maps/readingPlace';
import {ReadingPlaceSearch} from './ReadingPlaceSearch';
import {StopThumb} from './studio/TripPlaceThumb';
import './reading-place-picker.css';

const none:ReadingPlace[]=[];
type Props={label:string;value:string;placeholder?:string;limit?:number;place?:ReadingPlace;
  choices?:ReadingPlace[];change:(text:string,selected?:ReadingPlace)=>void};

// Preserve the original free-text input. Merely opening a document,
// typing notes or pasting a private address must not start a map lookup.
export function SinglePlaceField({label,value,place,choices=none,change,placeholder,limit=500}:Props){
  return <span className="qr-single-place">
    <PlaceSelect label={label} value={value} place={place} choices={choices} limit={limit} onPick={p=>change(p.label,p)}/>
    <input aria-label={label} value={value} placeholder={placeholder||label} maxLength={limit} onChange={event=>change(event.target.value)}/>
  </span>;
}

export function PlaceSelect({label,value,place,choices=none,onPick,limit=500,disabled,caption}:
  Pick<Props,'label'|'value'|'place'|'choices'|'limit'>&{onPick:(point:ReadingPlace)=>void;disabled?:boolean;caption?:string}){
  const [open,show]=useState(false);
  const [error,warn]=useState('');
  const id=useId();
  const active=value.trim()&&(place&&(place.placeId||place.placeKey||place.lat!=null||place.locationType||place.catalogPhoto)?place:
    destinationArea(value)?{label:value}:undefined);
  function pick(point:ReadingPlace){
    const selection=fieldLocation(point);
    if(!selection||selection.label.length>limit){warn('请选择具体地点，或返回手动填写。');return}
    onPick(selection);
    show(false);
  }
  return <>
    <button type="button" disabled={disabled} aria-label={'选择'+label} title={'选择'+label} aria-haspopup="dialog" aria-expanded={open}
      onClick={()=>{warn('');show(true)}}>
      {active?<StopThumb stop={active} option/>:<Icon name="map-pin" size={16}/>}{caption&&<span>{caption}</span>}
    </button>
    {open&&createPortal(<ModalDialog className="qr-place-picker" aria-labelledby={id} dismissOnBackdrop
      initialFocus="input[role=combobox]" onDismiss={()=>show(false)}>
      <header><DialogCloseButton className="qr-place-icon qr-place-close" label="取消选择地点" size={17} onClick={()=>show(false)}/>
        <h2 id={id}>选择{label}</h2></header>
      <ReadingPlaceSearch picker destination placesOnly places={choices} inputLabel={'查找'+label}
        initialQuery={value} onDirty={()=>warn('')} onChoose={(p,_,origin)=>pick(origin==='direct'&&!p.url?{...p,personalPin:true}:p)}/>
      {!error&&choices.length>0&&<div className="qr-place-shortcuts" aria-label="本次旅行">
        {choices.slice(0,5).map((p,i)=><button type="button" key={i} onClick={()=>pick(p)}>
          <StopThumb stop={p} option/><span>{p.label}</span>
        </button>)}
      </div>}
      {error&&<p role="alert" className="qr-place-error">{error}</p>}
    </ModalDialog>,document.body)}
  </>;
}
