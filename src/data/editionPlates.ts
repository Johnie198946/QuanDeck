import type {EditionKind} from './workNote';

// These are decorative plates, separate from the labelled figures backed by
// the author's data. Each can travel with the exported document while offline.
const series=(length:number,render:(i:number)=>string)=>Array.from({length},(_,i)=>render(i)).join('');
function studyPlate(){
 const sky=series(34,i=>{
   const x=16+(i*181)%505,y=18+(i*43)%203;
   return '<circle cx="'+x+'" cy="'+y+'" r="'+(i%5===0?1.8:.85)+'" opacity="'+(.32+(i%7)*.09).toFixed(2)+'"/>';
 });
 const ridges=(rear:boolean)=>series(36,i=>{
   const y=rear?153:257;
   const line=rear?'M-8 '+(y+i*4)+' C120 '+(251+i*5)+' 145 '+(80+i*7)+' 282 '+(171+i*4)+' S424 '+(270+i*6)+' 530 '+(135+i*4):
     'M-8 '+(y+i*4)+' C83 '+(135+i*5)+' 192 '+(386+i*2)+' 346 '+(199+i*5)+' Q438 '+(103+i*5)+' 526 '+(209+i*4);
   return '<path d="'+line+(i===0?' V400H-12Z':'')+'" fill="'+(i?'none':rear?'#2750bc':'#0d2259')+'" stroke="'+
     (rear?'#accbfe':'#8edbe3')+'" stroke-width="'+(i%6===0?1.4:.8)+'" stroke-opacity="'+(1-i*.022).toFixed(2)+'"/>';
 });
 return '<rect width="504" height="380" fill="#122c67"/>'+
   '<g fill="#eff6ff">'+sky+'</g>'+
   '<g fill="none" stroke="#b5d8ff" stroke-opacity=".35"><circle cx="309" cy="153" r="109"/><circle cx="309" cy="153" r="136"/>'+
   '<ellipse cx="309" cy="153" rx="285" ry="49" transform="rotate(-27 309 153)"/>'+
   '<path d="M0 153h504M309 0v380" stroke-dasharray="3 7"/></g>'+
   '<circle cx="309" cy="153" r="84" fill="#ffad74"/>'+
   '<g stroke="#fff6d5" stroke-linecap="round"><path d="M95 72v26M82 85h26M428 65v15M421 72h14"/><circle cx="179" cy="113" r="3" fill="#fff6d5"/></g>'+
   ridges(true)+ridges(false);
}

function briefPlate(){
 const leaves=series(9,i=>'<path d="M0 0Q-172 -59 -137 -223Q28 -205 0 0Z" transform="rotate('+(i*22-54)+')" fill="'+
   ['#49315d','#825289','#b998bc','#efbf9b','#f9e3d0','#d79d91','#b3798c','#794673','#49264f'][i]+'" stroke="#341e43" stroke-width="1.5"/>');
 return '<rect width="504" height="380" fill="#f6eee9"/><g transform="translate(250 281)">'+leaves+
   '<circle r="25" fill="#fdb776" stroke="#341e43" stroke-width="2"/></g>';
}

function planPlate(){
 const steps=series(6,i=>'<g transform="translate('+(10+i*75)+' '+(321-i*43)+')">'+
   '<path d="M0 0l64 -37 43 25 -64 37Z" fill="'+(i===5?'#f7b664':'#bfe3c6')+'"/>'+
   '<path d="M0 0l43 25v270l-43 -25Z" fill="#287d6c"/><path d="M43 25l64 -37v270l-64 37Z" fill="#165744"/></g>');
 return '<rect width="504" height="380" fill="#e2f2e6"/><g fill="none" stroke="#87bb9e" stroke-width="1">'+
    series(16,i=>'<path d="M0 '+(i*36)+'l504 -291M504 '+(i*36)+'L0 '+(i*36-291)+'"/>')+
    '</g><g stroke="#0e4337" stroke-width="1.8">'+steps+'<circle cx="438" cy="60" r="34" fill="#f58f4a"/></g>';
}

export function publicationArt(mode:EditionKind|'note'){
 return '<svg class="plate" aria-hidden="true" viewBox="0 0 504 380" preserveAspectRatio="xMidYMid slice" xmlns="http://www.w3.org/2000/svg">'+
   (mode==='management'?planPlate():mode==='briefing'?briefPlate():studyPlate())+'</svg>';
}

// Scalable fallback and picker preview. The reader overlays its own local
// mist photograph when available, keeping this plate out of photo galleries.
export function journalPlate(){
 const trees=series(76,i=>{
   const x=1210-i*16,y=Math.round(87+i*5+9*Math.sin(i/4)+5*Math.sin(i*1.23));
   return '<path transform="translate('+x+' '+y+') scale('+(1+((i*19)%8)*.13).toFixed(2)+')" d="M0-27l-6 19 4-2-7 13 5-2-9 16h24L4 1l5 3-7-15 4 2Z"/>';
 });
 return '<svg class="journal-art" aria-hidden="true" viewBox="0 0 1200 460" preserveAspectRatio="xMidYMid slice" xmlns="http://www.w3.org/2000/svg">'+
   '<defs><linearGradient id="sky" x2="0" y2="1"><stop stop-color="#090f13"/><stop offset=".72" stop-color="#a0a8aa"/></linearGradient>'+
   '<linearGradient id="mist" x2="0" y2="1"><stop stop-color="#d6dcda" stop-opacity="0"/><stop offset=".6" stop-color="#c6cdcc" stop-opacity=".55"/><stop offset="1" stop-color="#b9bdb7" stop-opacity="0"/></linearGradient></defs>'+
   '<path d="M0 0H1200V460H0Z" fill="url(#sky)"/>'+
   '<path d="M0 79l130 48 82-1 114 55 73 9 142 65 139 10 212 113H0Z" fill="#404b50"/>'+
   '<path d="M0 204l82-13 43 23 86 13 109 61 90 13 137 82H0Z" fill="#1e302f"/>'+
   '<path d="M1200 0L995 95 840 118 646 244 392 312 98 460H1200Z" fill="#223932"/>'+
   '<path fill="url(#mist)" d="M0 52L1200 156V397H0Z"/>'+
   '<g fill="#132822">'+trees+'<path d="M1200 81L5 460H1200Z"/></g>'+
   '<path d="M0 118q333 218 697 245l258 97H0Z" fill="#0a1a19"/>'+
   '<path fill="url(#mist)" opacity=".6" d="M0 315L1200 150V396L0 512Z"/></svg>';
}
