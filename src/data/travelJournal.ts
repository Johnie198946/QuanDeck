import {journalPlate} from './editionPlates';

export const journalLayouts=[
  {id:'field',name:'山野图志',detail:'雾林长卷、墨迹题签与竖排书名'},
  {id:'island',name:'可爱海岛',detail:'海岛明信片与邮票拼贴'},
  {id:'zen',name:'禅意山水',detail:'留白、竖题与水墨长卷'},
  {id:'rail',name:'日系治愈',detail:'海边电车与横线手账'},
  {id:'film',name:'胶片漫游',detail:'宽银幕夜景与胶片分镜'},
] as const;
export type JournalLayout=typeof journalLayouts[number]['id'];
export const journalLayout=(key?:string)=>journalLayouts.find(l=>l.id===key)??journalLayouts[0];

// Original decorative plates. No data, network resources or geographic claims.
const repeat=(n:number,draw:(i:number)=>string)=>Array.from({length:n},(_,i)=>draw(i)).join('');
function plate(scene:string){
  return `<svg class="journal-art" aria-hidden="true" viewBox="0 0 1200 460" preserveAspectRatio="xMidYMid slice" xmlns="http://www.w3.org/2000/svg">${scene}</svg>`;
}
function island(){
  const palm=`<path d="M20 4Q-13 -82 0 -149" stroke="#985735" fill="none" stroke-width="15"/>
    <path d="M0 -141Q-90 -193 -114 -114L-64 -138 -68 -126Q-26 -150 0 -141Q-59 -147 -67 -77L-37 -102 -37 -90Q-18 -130 0 -141Q27 -135 45 -89L54 -100 66 -76Q72 -126 0 -141Q56 -152 110 -114L101 -137 122 -126Q75 -185 4 -145Q-10 -217 -61 -204L-37 -180 -54 -181Z" fill="#166f60"/>
    <path d="M-2 -143Q52 -226 96 -189L77 -186 85 -181Z" fill="#489758"/>
    <circle cy="-136" r="13" fill="#ae5b2b"/><circle cx="15" cy="-132" r="11" fill="#d08c46"/>`;
  const ripples=repeat(33,i=>`<path d="M${(i*181)%1210-20} ${274+(i*43)%179} q10 6 20 0t20 0" stroke-width="4" fill="none" stroke="#fffee9" opacity=".75"/>`);
  const birds=repeat(3,i=>`<path transform="translate(${615+i*73} ${88-(i%2)*28})" d="M0 2Q13 -3 24 12Q36 -4 49 2" stroke="#215772" fill="none" stroke-linecap="round" stroke-width="5"/>`);
  return plate(`<rect width="1200" height="460" fill="#a1e3ef"/>
    <circle cx="961" cy="123" r="85" fill="#ffdc63"/>
    <g fill="#fffdf2"><path d="M-60 154Q26 62 115 107C144 8 293 26 320 99C375 70 416 108 431 131Q477 111 522 155Z"/>
    <path d="M900 188q34 -65 94 -45q11 -29 53 -26q56 -102 145 -21l44 30v62Z"/></g>${birds}
    <path d="M0 227Q249 213 465 226T1200 222V460H0Z" fill="#29bcb8"/>
    <path d="M0 310Q190 272 420 298T931 311Q1100 295 1200 306V460H0Z" fill="#72d8cd"/>${ripples}
    <ellipse cx="762" cy="282" rx="213" ry="16" fill="#d8faee"/><ellipse cx="762" cy="277" rx="190" ry="13" fill="#199a93"/>
    <path d="M573 276Q696 185 771 216Q862 212 950 275Q780 293 573 276Z" fill="#ffe8ae"/>
    <g transform="translate(724 239) rotate(-14) scale(.91)">${palm}</g>
    <g transform="translate(774 231) rotate(18) scale(.72)">${palm}</g>
    <path d="M661 252q-12 -34 22 -33q17 -27 42 -3q20 -17 36 15q31 -35 49 7q37 -24 46 11Z" fill="#4a9d59"/>
    <g transform="translate(944 327) rotate(-7)"><path d="M21 27Q-8 -32 51 -50C145 -76 137 31 228 -8Q202 -58 239 -60Q259 -26 288 -44Q294 -4 246 0Q202 80 66 62Z" fill="#27669b"/>
    <path d="M19 21Q59 54 160 38Q78 97 19 21Z" fill="#fffdf5"/>
    <circle cx="47" cy="1" r="5" fill="#123a5a"/><circle cx="34" cy="12" r="6" fill="#ff9a8d"/>
    <path d="M78 -63q-10 -48 -39 -33m44 33q3 -45 25 -40" fill="none" stroke="#f6fff7" stroke-width="8" stroke-linecap="round"/></g>
    <path d="M0 396Q152 318 342 382T703 435Q1004 370 1200 406V460H0Z" fill="#16a7ae" opacity=".86"/>`);
}
function zen(){
  const mist=repeat(21,i=>`<path d="M${(i*177)%1040} ${252+(i*41)%190}h${38+(i*119)%300}" stroke="#fcf7e9" stroke-width="${i%4+1}" opacity=".65"/>`);
  const pines=repeat(35,i=>`<path transform="translate(${i*14-6} ${291+i*3.5-(i%4)*6}) scale(${.46+(i*71%37)*.01})" d="M0 0v-94m0 2l-15 32 11 -5 -19 33 17 -6 -25 36h63L10 -36l12 6 -20 -35 11 6Z" fill="#263e37" stroke="#263e37"/>`);
  const cranes=repeat(4,i=>`<path transform="translate(${440+i*43} ${75+i*14-23*(i%2)}) rotate(${10-i*5})" d="M-16 -2Q-5 -2 0 6Q8 -7 23 -6Q8 -2 0 10Q-4 4 -16 -2Z" fill="#273b36"/>`);
  return plate(`<rect width="1200" height="460" fill="#f3f0e4"/><circle cx="808" cy="137" r="74" fill="#c45843"/>${cranes}
    <path d="M0 174L145 129L302 195 485 123 528 133 627 80 721 142 760 139 908 213 1030 172 1200 101V460H0Z" fill="#d3daca"/>
    <path d="M0 230L170 139 224 123 262 110 358 168 392 168 536 227 667 182 709 191 872 142 916 154 1008 119 1104 163 1200 155V460H0Z" fill="#a9bcad"/>
    <path d="M0 206L136 189 320 218 402 215 500 256 709 243 913 211 977 162 1160 208 1200 198V460H0Z" fill="#78918a"/>
    <path d="M0 276Q258 288 514 269T1200 278V460H0Z" fill="#e5e9df"/>${mist}
    <path d="M600 270l273 -54 65 -33 112 12 80 -46 90 -1v122Z" fill="#405e56" opacity=".88"/>
    ${pines}<path d="M0 270Q125 282 248 340L410 358 482 397 627 412 740 460H0Z" fill="#253d37"/>
    <path d="M1200 324q-163 49 -401 75L679 460H1200Z" fill="#49645d"/>
    <path d="M667 345h104l-25 9h-61Z" fill="#364c40"/><path d="M713 346v-56l-31 48h28Z" fill="#fffdf5" stroke="#62796d" stroke-width="2"/>`);
}
function rail(){
  const windows=repeat(9,i=>`<g transform="translate(${i*53} 0)"><rect width="39" height="43" rx="4" fill="#486979"/><path d="M0 16h39V3H0Z" fill="#a5cbd3"/><path d="M4 39l20 -21h7L11 39Z" fill="#8db9ca"/></g>`);
  const posts=repeat(7,i=>`<path transform="translate(${i*203-52} 0)" d="M0 362V163M-8 176h60m-52 23 34 -23m-34 -14v-18" stroke-width="5"/>`);
  const flowers=repeat(152,i=>{
    const x=i*193%420-70,y=(i*57)%126-Math.max(x,0)*.13;
    return `<circle cx="${x}" cy="${y}" r="${5+i%16}" fill="${['#ffced6','#eaa2b3','#ffe3de','#fff1ef'][i%4]}"/>`;
  });
  const petals=repeat(40,i=>`<ellipse transform="translate(${i*117%1200} ${i*71%394}) rotate(${i*17})" rx="10" ry="5" fill="#ffd2dc"/>`);
  return plate(`<rect width="1200" height="460" fill="#b7dfef"/><circle cx="865" cy="87" r="59" fill="#fff3cd"/>
    <path d="M0 150Q121 73 230 122C278 35 421 64 451 110Q501 99 558 140L750 150M894 147q28 -44 80 -32q56 -111 136 -39q38 -24 104 0v71Z" fill="#fffdf4"/>
    <path d="M0 238Q210 198 301 160L388 171 540 71 568 71 730 168 802 189 938 145 1142 204 1200 165V270H0Z" fill="#7296ae"/>
    <path d="M474 114l66 -43h28l74 45 -48 -12 9 14 -45 -17 -36 23 5 -14Z" fill="#fff7ee"/>
    <path d="M0 173L203 149 335 185 404 179 601 231 657 223 842 241 1021 175 1161 165 1200 141V302H0Z" fill="#709c91"/>
    <path d="M0 253H1200V385H0Z" fill="#689fb5"/>
    <path d="M20 295h187m-51 18h90m590 -21h75m10 24h113m-38 -35h195" stroke="#d4f1ee" stroke-width="4"/>
    <g fill="none" stroke="#41576b"><path d="M0 178Q360 169 560 184T1200 176M0 209Q295 195 642 213T1200 211" stroke-width="3"/>${posts}</g>
    <path d="M0 361H1200V400H0Z" fill="#405667"/>
    <g transform="translate(275 231)"><path d="M0 119V17Q5 0 24 0H551Q579 0 582 23L592 119Z" fill="#fff5d6"/>
    <path d="M0 80H589V119H0Z" fill="#317974"/><path d="M0 73H588" stroke="#f7ad5f" stroke-width="5"/>
    <g transform="translate(20 21)">${windows}</g><rect x="511" y="18" width="61" height="50" rx="6" fill="#364f66"/>
    <circle cx="559" cy="93" r="9" fill="#ffe5a6"/><circle cx="523" cy="93" r="9" fill="#ffe5a6"/>
    <path d="M188 0l45 -21 49 21m-62 -22h26" fill="none" stroke="#43596b" stroke-width="5"/>
    <circle cx="68" cy="119" r="13" fill="#263940"/><circle cx="544" cy="119" r="13" fill="#263940"/></g>
    <path d="M0 336Q130 301 201 372Q486 420 739 371Q1046 341 1200 346V460H0Z" fill="#62896b"/>
    <path d="M0 83Q130 85 319 22M0 87L147 1M0 90L91 156" stroke="#6e534c" stroke-width="14" fill="none"/>${flowers}
    <g transform="translate(1200 26) scale(-.87 .9)">${flowers}</g><g transform="translate(34 417)">${flowers}</g>
    <g transform="translate(1200 402) scale(-1.22 1)">${flowers}</g>${petals}`);
}
function film(){
  const buildings=repeat(38,i=>{
    const height=25+(i*97)%121;
    return `<g transform="translate(${i*32} ${310-height})"><rect width="34" height="${height}" fill="${i%2?'#3d4262':'#262841'}"/>
      ${repeat(Math.floor((height-6)/16),k=>`<path d="M${4+(i+k)%2*9} ${9+k*16}h5m5 0h5" stroke="${(i+k)%3?'#ffc298':'#9197ae'}" stroke-width="6"/>`)}</g>`;
  });
  return plate(`<rect width="1200" height="460" fill="#484769"/><path d="M0 195Q350 108 751 148T1200 72V460H0Z" fill="#96617a"/>
    <path d="M0 204Q330 162 671 185T1200 147V460H0Z" fill="#e99477"/>
    <circle cx="834" cy="165" r="96" fill="#ffe19c"/>
    <path d="M0 244L239 149 419 210 490 177 613 240 900 188 1200 245V311H0Z" fill="#895671"/>
    ${buildings}<rect y="310" width="1200" height="150" fill="#242d49"/>
    ${repeat(110,i=>`<path d="M${i*107%1191} ${310+i*47%133}h${i%7*4+4}" stroke="${i%4?'#bf7c83':'#ffbc76'}" opacity=".65" stroke-width="3"/>`)}
    <path d="M730 300L770 138L778 20L786 138L828 300M746 236L810 201L760 160L798 115M810 236L746 201L798 160L770 115" stroke-width="7" stroke="#392a38" fill="none"/>
    <path d="M755 111H802V128H755ZM740 196H818V211H740Z" fill="#2b2535"/><circle cx="778" cy="18" r="6" fill="#ffe282"/>
    <path d="M0 323H1200V354H0ZM95 340H129V460H95ZM600 340H627V460H600ZM1124 340H1158V460H1124Z" fill="#161924"/>
    <path d="M0 307H1200" stroke="#181928" stroke-width="5"/>${repeat(42,i=>`<path d="M${29*i} 306v25" stroke="#181928" stroke-width="4"/>`)}
    <path d="M0 50Q226 158 416 -32M0 103Q218 203 548 -35M0 43Q260 142 502 -48" fill="none" stroke="#211b2e" stroke-width="5"/>`);
}
export function journalArt(layout:JournalLayout){
  switch(layout){
    case 'island':return island();
    case 'zen':return zen();
    case 'rail':return rail();
    case 'film':return film();
    default:return journalPlate();
  }
}
