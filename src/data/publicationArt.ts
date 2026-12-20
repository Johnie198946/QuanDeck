import type {EditionKind} from './workNote';

// Decorative plate. It encodes the edition, never quantitative project values.
export function publicationArt(mode:EditionKind|'note'){
 const band=mode==='management'?['#20564d','#b3d8cd','#7aab8e','#ffb479']:mode==='briefing'?
  ['#52356d','#d6c5ed','#9977c8','#ffc886']:['#15394b','#8bb3c1','#2c7984','#ff784b'];
 const [dark,light,accent,sun]=band;
 const rows=Array.from({length:13},(_,i)=>i);
 const ribbon=rows.map(i=>'<path d="M -20 '+(208+i*16)+' C 145 '+(316+i*12)+', 186 '+(107+i*12)+', 317 '+(137+i*16)+' S 400 '+(258+i*8)+', 548 '+(89+i*19)+'" stroke="'+light+'" stroke-width="'+(i===10?'3':'1.5')+'" opacity="'+(.45+i*.04)+'" fill="none"/>').join('');
 const geometry=mode==='management'?rows.slice(0,6).map(i=>'<rect x="'+(56+i*50)+'" y="'+(270-i*30)+'" width="144" height="52" rx="9" fill="'+(i===5?sun:light)+'" fill-opacity="'+(.45+i*.11)+'" stroke="'+dark+'" stroke-width="3"/>').join(''):
 mode==='briefing'?rows.slice(0,7).map(i=>'<rect transform="translate('+(50+46*i)+' '+(175-14*i)+') skewY(-20)" width="94" height="172" rx="5" fill="'+(i===6?sun:i%2?accent:light)+'" stroke="'+dark+'" stroke-width="3"/>').join(''):
 '<circle cx="322" cy="133" r="81" fill="'+sun+'"/>'+ribbon;
 return '<svg class="plate" aria-hidden="true" viewBox="0 0 504 380" xmlns="http://www.w3.org/2000/svg"><rect width="504" height="380" fill="'+dark+'"/><g stroke="'+accent+'" stroke-width="1" opacity="0.5">'+rows.map(i=>'<path d="M'+(12+40*i)+' 0v380M0 '+(10+30*i)+'h504"/>').join('')+'</g>'+geometry+'</svg>';
}

export const publicationStyle=`
*{box-sizing:border-box}
:root{--ink:#182b32;--muted:#5b686a;--hair:#d7dfdd;--color:#20646e;--wash:#edf4f3;--paper:#fff;--signal:#b24821;--radius:15px;scroll-padding-top:5.1rem}
html{background:#f6f6f3}
body{margin:0;font:16px/1.87 -apple-system,BlinkMacSystemFont,"Segoe UI","PingFang SC","Noto Sans CJK SC","Microsoft YaHei",sans-serif;color:var(--ink);text-wrap:pretty;overflow-wrap:anywhere;font-variant-numeric:tabular-nums}
body.briefing{--color:#5e407f;--wash:#f3eff8;--hair:#e4deec;--ink:#2e233a;--signal:#975330}
body.management{--color:#215c4f;--wash:#eff6f0;--hair:#d4e4dc;--ink:#1c3026;--signal:#a75b26}
a{color:var(--color);text-underline-offset:.24em;text-decoration-color:currentColor}
a:focus-visible,summary:focus-visible{outline:2px solid var(--signal);outline-offset:4px}
a:hover{color:var(--signal)}
h1,h2,h3,h4,h5,h6,p,figure,blockquote,ul,ol{margin:0}
svg,img{display:block;width:100%;max-width:100%;height:auto}
nav{position:sticky;top:0;z-index:3;background:#f6f6f3f5;border-bottom:1px solid var(--hair);backdrop-filter:blur(15px)}
nav>div,main,.end{width:min(1100px,92vw);margin:auto}
nav>div{display:flex;align-items:center;gap:26px;overflow:auto;white-space:nowrap;scrollbar-width:thin;min-height:56px}
nav a{text-decoration:none;color:var(--muted);font-size:13px}
nav a:first-child{color:var(--ink);font-size:15px;font-weight:730;margin-right:auto}
.cover{display:grid;grid-template-columns:1.12fr 1fr;align-items:center;gap:5%;padding:clamp(36px,6vw,90px) 0}
.cover>div,.cover figure{min-width:0}
.kicker,.label{display:flex;gap:9px;align-items:center;flex-wrap:wrap;color:var(--color);font-size:13px;font-weight:650}
.kicker:before{content:"";display:inline-block;width:22px;height:2px;background:var(--signal)}
h1{font-size:clamp(32px,4.2vw,60px);letter-spacing:-.035em;font-weight:720;line-height:1.16;margin:20px 0 24px;text-wrap:balance}
.cover p{font-size:clamp(16px,1.55vw,19px);line-height:1.83;color:var(--muted)}
.cover time{display:block;font-size:13px;margin-top:24px;color:var(--muted)}
.plate,.cover figure img{aspect-ratio:1.32;object-fit:cover;border-radius:6px 40px 6px 6px}
.briefing .cover{grid-template-columns:1.4fr 1fr}
.briefing .plate{border-radius:100vw 100vw 4px 4px}
.management .cover{padding-block:40px}
.management h1{font-size:clamp(32px,4vw,50px)}
.management .plate{border-radius:22px}
.chapter{position:relative;padding:clamp(24px,4.4vw,58px) clamp(20px,6.1vw,76px);background:var(--paper);border-radius:18px;box-shadow:0 1px 0 #0001;margin-bottom:22px}
.chapter:target{outline:2px solid var(--color)}
.chapter>:first-child{margin-top:0}
.chapter h2{display:flex;align-items:baseline;gap:18px;line-height:1.38;margin-bottom:21px;font-size:clamp(22px,2.7vw,32px);letter-spacing:-.02em}
.chapter h2 span{font:inherit;font-size:.78em;font-weight:500;line-height:1.3;color:var(--signal)}
.chapter :is(h3,h4,h5,h6){margin:28px 0 8px;line-height:1.45}
.chapter h3{font-size:22px}.chapter h4{font-size:19px}.chapter h5{font-size:17px}.chapter h6{font-size:16px;color:var(--color)}
.chapter>p{margin-top:14px;white-space:pre-wrap;max-width:52em;line-height:1.94}
.chapter strong{font-weight:670}
.quote{position:relative;border-left:4px solid var(--signal);font-size:clamp(18px,2vw,23px);font-weight:580;line-height:1.65;background:var(--wash);padding:20px 26px;margin:24px 0;white-space:pre-wrap}
sup{font-weight:600;font-size:12px;line-height:1.2;color:var(--color)}
sup a{text-decoration:none}
.caption,figcaption,.meta,small{font-size:13px;line-height:1.66;color:var(--muted)}
figcaption{margin:10px 0 0}
figure.story{margin:26px 0}figure.story img,figure.story svg{max-height:480px;object-fit:contain;border-radius:12px;background:var(--wash)}

.story>a{display:block;padding:16px;background:var(--wash);border-radius:12px}
.chapter h4.part{margin-top:26px;font-size:16px;color:var(--color)}
.scroll{overflow:auto;margin-block:15px 24px;border:1px solid var(--hair);border-radius:var(--radius)}
table{border-collapse:collapse;width:100%;text-align:left;font-size:15px;line-height:1.7}
td,th{padding:15px 16px;vertical-align:top;min-width:9em;white-space:pre-line}
td{border-top:1px solid var(--hair)}th{background:var(--color);color:white;font-size:14px}
td:first-child{min-width:7em;color:var(--color);font-weight:620}
tbody tr:nth-child(even){background:var(--wash)}
.cues,.track,.checks,.sources{list-style:none;padding:0;margin:16px 0 24px}
.cues,.track{display:grid;gap:12px;grid-template-columns:repeat(auto-fit,minmax(min(195px,100%),1fr))}
.cues li,.track li{padding:17px 18px;background:var(--wash);border-radius:var(--radius);font-size:15px;line-height:1.65}
.track,.sources{counter-reset:steps}
.track li,.sources li{counter-increment:steps}
.track li:before,.sources li:before{content:counter(steps,decimal-leading-zero);display:block;color:var(--signal);font-size:13px;font-weight:670}
.track li:before{padding-bottom:10px;margin-bottom:11px;border-bottom:1px solid var(--hair)}
.track li:last-child{background:var(--color);color:#fff}.track li:last-child:before,.track li:last-child small{color:#fff}
.checks li,.sources li{display:grid;grid-template-columns:26px minmax(0,1fr);align-items:baseline;gap:10px;padding:13px 0;border-top:1px solid var(--hair)}
.checks b{border-radius:50%;background:var(--wash);text-align:center;line-height:26px;color:var(--color)}
.checks .checked b{background:var(--color);color:white}
.cues strong{display:block;color:var(--color);font-size:20px;margin-bottom:7px}
.sources li:target{background:var(--wash)}
.sources small{display:block;margin-top:4px}
.code{background:var(--wash);padding:24px;white-space:pre-wrap}
.end{display:flex;justify-content:space-between;gap:20px;align-items:center;color:var(--muted);font-size:13px;padding:20px 0 48px}
.briefing .chapter h2 span{font-family:inherit;font-weight:650;font-size:15px;line-height:1.6;border:1px solid var(--hair);border-radius:32px;padding:3px 14px}
.management .track{display:block;padding-left:20px;border-left:2px solid var(--hair);margin-left:6px}
.management .track li{position:relative;display:flex;align-items:baseline;gap:20px;margin-bottom:12px}
.management .track li:before{border:none;padding:0;margin:0}
.management .track li:after{content:"";position:absolute;left:-27px;top:24px;width:12px;height:12px;background:var(--color);border-radius:50%}
@media(max-width:740px){
body{font-size:15px}.cover,.briefing .cover{grid-template-columns:1fr;gap:22px}.cover figure svg,.cover figure img{aspect-ratio:1.85;object-fit:cover}
nav>div{gap:18px;min-height:48px}.chapter{margin-bottom:14px}.scroll{margin-right:-8px}td,th{padding:12px}
}
@media print{
@page{margin:17mm 14mm;size:A4}
*{-webkit-print-color-adjust:exact;print-color-adjust:exact}nav,.end a{display:none}
html,.chapter{background:white}.chapter{box-shadow:none;border-radius:0;outline:none!important;padding:18px 0;margin:0}
main,.end{width:auto}.cover,.briefing .cover{grid-template-columns:1.6fr 1fr;padding:10px 0 23px;gap:6%;border-bottom:1px solid var(--hair)}
.cover p{font-size:11pt}h1,.management h1{font-size:23pt}
.chapter h2{font-size:17pt}.chapter h3,.quote{font-size:13pt}table,.cues li,.track li,th{font-size:9pt}
body{font-size:10.5pt}h1,h2,h3,h4,h5,h6{break-after:avoid}
figure,tr,li,.quote,.cover{break-inside:avoid}.scroll{overflow:visible}td,th,td:first-child{min-width:0;padding:7px}
}
`;
