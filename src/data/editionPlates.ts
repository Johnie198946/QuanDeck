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

// A stylised book jacket, never presented as a place photo or a route map.
export function journalPlate(){
 const glints=series(38,i=>'<path d="M'+(50+(i*267)%1051)+' '+(279+(i*57)%126)+'h'+(10+(i*19)%52)+'"/>');
 const trees=series(19,i=>'<path transform="translate('+(i*15-15)+' '+(305+i*6)+') scale('+(1.4-i*.047).toFixed(2)+')" d="M0 0l-22 -3 14 -27 -9 2 12 -24 -6 1 11 -40 10 40 -5 -1 12 24 -8 -2 13 27Z"/>');
 return '<svg class="journal-art" aria-hidden="true" viewBox="0 0 1200 460" preserveAspectRatio="xMidYMid slice" xmlns="http://www.w3.org/2000/svg">'+
   '<rect width="1200" height="460" fill="#ffd4a1"/><path fill="#ffe5b8" d="M0 0h1200v80q-145 -35 -294 0T540 51 0 90Z"/>'+
   '<circle cx="857" cy="129" r="82" fill="#fa7850"/>'+
   '<path fill="#d99675" d="M0 0l160 56 157 88 105 -14 56 10 64 -31 131 72 60 -15 67 7 136 -48 61 8 90 -47 113 6v225H0Z"/>'+
   '<path fill="#598d88" d="M0 38l182 35 212 116 135 -34 87 19 74 41 77 -23 95 28 220 -70 118 -35v169H0Z"/>'+
   '<path fill="#b2d8c9" d="M0 248h1200v212H0z"/>'+
   '<path fill="#58a6a2" d="M0 258H720l-140 5 143 7 -206 19 302 5 -184 28 220 18L0 444ZM1200 274l-286 11 200 10 -148 11 234 44Z"/>'+
   '<path fill="#fce6b6" d="M786 248h157l-79 10 45 10 -61 10 77 7 -117 2 26 -20 -53 -4 65 -6Z"/>'+
   '<g stroke="#fff7d4" stroke-width="2.4" stroke-linecap="round" opacity=".8">'+glints+'</g>'+
   '<path fill="#29636b" d="M0 78l84 11 81 39 95 11 136 65 81 14 109 55L0 265ZM1200 142l-124 45 -63 11 -83 62h270Z"/>'+
   '<path fill="#18434a" d="M0 183L180 203 363 312l-363 17ZM1200 195l-61 21 -135 68 196 10Z"/>'+
   '<path fill="#fdf8d6" d="M920 209v95h-42Z M925 238l28 66h-28Z"/><path fill="#8d4b34" d="M870 309h91l-14 10h-64z"/>'+
   '<g fill="#0f3943">'+trees+'<path d="M0 252q173 124 283 131t249 77H0ZM1200 276q-126 64 -179 71t-187 113h366Z"/></g>'+
   '<path stroke="#274859" stroke-width="3" fill="none" stroke-linecap="round" d="M627 83q14 -4 20 6 2 -7 16 -11M686 53q11 -3 16 4 3 -6 14 -7M658 110q9 -2 16 3 1 -4 10 -7"/>'+
   '</svg>';
}
