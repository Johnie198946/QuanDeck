import {fieldJournalControls,fieldJournalMotion} from './fieldJournalMotion';

// Only appended to the self-contained 山野图志 edition. Keep all controls
// regular anchors so that the same document works inside a sandbox and offline.
const paperStyle=`
.journal[data-layout=field]{
 --serif:"EB Garamond",Baskerville,Georgia,"FOT-筑紫Aオールド明朝 Pr6 R","Songti SC","Hiragino Mincho ProN","Noto Serif CJK SC","Source Han Serif SC",SimSun,serif;
 --title:"FOT-清御隷書体 Std R","Journey Ink Partial","Baoli SC",STLiti,LiSu,var(--serif);
 --ink:FieldInk,var(--title);
 font:400 15px/2 var(--serif);letter-spacing:.04em;font-synthesis:none
}
.journal .field-brand,.journal .field-menu,.journal .field-edge,.journal .field-strip{display:none}
.journal .cover .mast h1 span{margin:0;font:inherit;letter-spacing:inherit;display:inline}
 .journal .mast :is(i,em){font-style:normal}
@media screen{
 .journal[data-layout=field]{
   --accent:#faf8f1;--muted:#cececa;--rule:#e8e8df4a;--paper:transparent;--inset:clamp(20px,9vw,148px);
   --page:min(960px,100% - var(--inset) * 2);--measure:min(660px,100% - var(--inset) * 2);
   color:#f8f6f0;background:#050706;color-scheme:dark;max-width:none;min-height:100svh;
   margin:0;padding:0 0 clamp(80px,14vw,220px);position:relative;isolation:isolate
 }
 .journal:before{
   content:"";position:fixed;inset:0;z-index:-2;pointer-events:none;
   background:linear-gradient(180deg,#020403ed,#030504a8 30%,#010302bf 76%,#000e),var(--forest,linear-gradient(#676d6b,#12231e)) center/cover no-repeat
 }
 .journal :is(a,summary){color:inherit;text-underline-offset:.36em;text-decoration-thickness:1px;text-decoration-color:#ebece080}
 .journal a:hover{text-decoration-color:currentColor}
 .journal :is(a,summary):focus-visible{outline:2px solid #fff;outline-offset:4px}
 .journal :is(article,nav,section){scroll-margin-top:clamp(16px,4vh,48px)}
 .journal :is(b,strong){font-weight:600}
 .journal img,.journal .activity-pic img,.journal .locator svg,.journal .place-print svg{border-radius:0}
 .journal :is(small,.online,.visit-key small,.route li span a,.story figcaption,.checks .checked span){color:var(--muted)}
 .journal :is(.risk,aside.risk){color:#ffd1a6}
 .journal .cover,.journal .cover:has(>.card-credit){
   --g:clamp(20px,3.7vw,62px);padding:clamp(95px,14svh,158px) 8% clamp(80px,12svh,146px);
   display:flex;flex-direction:column;justify-content:center;align-items:center;min-height:clamp(460px,83svh,1000px);
   margin:0;border-radius:0;background:none;text-align:center;gap:0
 }
 .journal .cover .field-mist{position:absolute;inset:0;max-width:none;z-index:-2;background:var(--forest) center/cover;
   mask-image:linear-gradient(#000 68%,transparent)}
 .journal .cover>img{mask-image:linear-gradient(#000 80%,transparent)}
 .journal .cover:after,.journal .cover:has(.journal-art):after{background:linear-gradient(180deg,#000c,#0006 30%,#01040380 65%,transparent)}
 .journal .cover:has(.field-mist):after{background:linear-gradient(180deg,#000e,#06070a52 35%,#02040333 70%,transparent)}
 .journal .cover .field-brand,.journal nav>b,.journal>aside>b:first-child,.journal #overview h2{
   display:inline-block;font:400 26px/1.5 var(--ink);color:#fff;filter:brightness(0) invert(.97);letter-spacing:.14em
 }
 .journal .cover .field-brand{position:absolute;left:var(--g);top:var(--g);font-size:clamp(19px,2vw,28px)}
 .journal .cover>a,.journal .cover>small{
   inset:auto var(--g) 23px auto;color:#f8f7f2e6;padding:0;border-radius:0;background:none;font:400 12px/2 var(--serif);
   letter-spacing:.08em;text-align:right;max-width:78%;text-shadow:0 1px 6px #000
 }
 .journal .cover>small.card-credit{position:relative;inset:auto;align-self:center;margin-top:18px;color:#fff;text-align:center;line-height:1.7}
 .journal .cover>a.field-menu{display:inline-flex;align-items:center;gap:14px;inset:var(--g) var(--g) auto auto;
   font-family:var(--ink);font-size:14px;letter-spacing:.16em;min-height:44px;color:#fff;text-shadow:none;
   scroll-margin-top:var(--g);filter:brightness(0) invert(.97) drop-shadow(0 1px 4px #000)}
 .journal .cover>img[src^="https:"]::after{inset:auto auto 60px var(--g);font-size:11px;max-width:35%}
 .journal .cover .mast{max-width:min(100%,760px);text-shadow:0 1px 12px #0009}
 .journal .cover .mast h1{font:400 clamp(24px,3.5vw,46px)/1.65 var(--serif);letter-spacing:.07em;text-wrap:balance}
 .journal .cover .mast h1.field-columns{
   display:flex;flex-direction:row-reverse;align-items:flex-start;justify-content:center;gap:.55em;
   font:400 clamp(31px,min(7vw,6.5svh),58px)/1.1 var(--title);letter-spacing:.14em
 }
 .journal .cover .mast .field-columns span{display:block;writing-mode:vertical-rl;text-orientation:upright;white-space:nowrap;
   filter:brightness(0) invert(.98) drop-shadow(0 1px 5px #0008);text-shadow:none}
 .journal .field-columns i{display:none}
 .journal .cover .mast>span{margin:clamp(28px,6svh,70px) auto 0;max-width:510px;line-height:2.1;
   font-size:clamp(12px,1.2vw,15px);letter-spacing:.09em;font-weight:400;color:#f2f1ec}
 .journal .cover .mast time{font:inherit;white-space:nowrap}
 .journal .field-edge{position:fixed;z-index:2;right:2.6%;top:50%;transform:translateY(-50%);writing-mode:vertical-rl;
   display:flex;gap:16px;align-items:center;padding:4px 9px;text-decoration:none;letter-spacing:.22em;font:400 16px/1.5 var(--ink);
   filter:brightness(0) invert(.98) drop-shadow(0 1px 4px #000)}
 .journal .field-edge:before,.journal .field-edge:after{content:"";height:1px;width:1.55em;background:#fff9}
 .journal>:is(nav,article,aside,#overview,.note-body){width:var(--page);margin-inline:auto}
 .journal .note-body:not(:empty){width:min(530px,100% - var(--inset)*2);padding:0;margin-block:clamp(32px,7vw,104px);line-height:2}
 .journal .note-body :is(h1,h2,h3,h4,h5,h6){font:400 1.45em/1.75 var(--serif);letter-spacing:.06em}
 .journal .note-body h1{font-size:1.95em}
 .journal .note-body h2{font-size:1.65em}
 .journal .note-body p+p{margin-top:1.4em}
 .journal .note-body .quote{border-left:1px solid var(--rule);padding-left:1.8em;color:inherit;margin-block:2.25em}
 .journal .note-body :is(.checks b,.chart summary){color:var(--accent)}
 .journal .note-body mark{background:#eed39b35;color:#fff7d1;border-radius:0}
 .journal .note-body .written-link{border:0;border-left:1px solid var(--rule);border-radius:0;padding:6px 22px}
 .journal .note-body :is(.written-file,.written-link small,.written-task[data-done=true]){color:var(--muted)}
 .journal .note-body .scroll th{background:#ffffff12}
 .journal .note-body :is(.scroll td,.scroll th,.chart){border-color:var(--rule)}
 .journal .note-body .plot{background:white;color:#171b1a;letter-spacing:normal}
 .journal .field-strip{display:flex;align-items:flex-start;justify-content:space-between;gap:7%;
   margin:clamp(80px,9vw,145px) auto clamp(92px,14vw,200px);max-width:1600px}
 .journal .field-strip a{width:23%;position:relative;text-decoration:none;display:block}
 .journal .field-strip a:first-child{width:33%;margin-top:3%}
 .journal .field-strip a:nth-child(2):not(:last-child){margin-top:13%}
 .journal .field-strip a:nth-child(2):last-child{width:34%;margin:9% 10% 0 0}
 .journal .field-strip a img{aspect-ratio:2/3;object-fit:cover}
 .journal .field-strip a:first-child img,.journal .field-strip a:nth-child(2):last-child img{aspect-ratio:3/2}
 .journal .field-strip i{position:absolute;left:-.2em;bottom:-.5em;font:400 clamp(70px,11vw,178px)/1 var(--title);
   filter:blur(2px);opacity:.38;pointer-events:none}
 .journal .field-strip a:first-child i{left:33%}
 .journal .field-strip a:nth-child(2) i{left:45%;bottom:auto;top:-.5em}
 .journal .field-strip span{position:relative;display:block;margin:14px 8% 0;line-height:1.65;letter-spacing:.1em;text-shadow:0 1px 6px #000}
 .journal .field-strip .upright{position:absolute;writing-mode:vertical-rl;top:0;right:100%;margin:0 .45em;
   font:400 clamp(16px,1.7vw,25px)/1.2 var(--title);letter-spacing:.13em;filter:brightness(0) invert(.97);text-shadow:none}
 .journal .field-strip a:first-child .upright{right:auto;left:100%}
 .journal .field-strip a:nth-child(2) .upright{top:auto;bottom:0}
 .journal :is(nav,aside,aside.risk),.journal .wishlist,.journal nav.index,.journal article .daily-advice{
   padding:0;background:none;border-radius:0
 }
 .journal>:is(nav,aside,#overview),.journal>nav.index{margin:clamp(65px,9vw,142px) auto 0}
 .journal>nav:not(.index){display:block;line-height:2.55}
 .journal nav:not(.index)>b{display:block;margin-bottom:18px}
 .journal nav:not(.index)>br{display:none}
 .journal nav:not(.index) a{font-size:15px;margin:0 1.7em 0 0}
 .journal nav.index .map-link{color:var(--muted);font-weight:400;letter-spacing:.07em}
 .journal nav.index div{margin-top:24px;column-gap:7%}
 .journal nav.index div a{border-color:var(--rule);color:inherit;gap:clamp(18px,2.3vw,36px);align-items:baseline;
   font-size:17px;font-weight:400;line-height:1.7;padding:1em 0}
 .journal nav.index time{font-size:14px;font-weight:400;letter-spacing:.07em;color:var(--muted);min-width:4.1em}
 .journal nav.index a small{margin-top:8px;line-height:1.8}
 .journal #overview{display:block;border:0;padding:0;background:none;outline:none;border-radius:0}
 .journal #overview h2{margin:0 0 8px}
 .journal article h2{font:400 clamp(25px,3.1vw,32px)/1.65 var(--serif);letter-spacing:.06em;margin:10px 0 24px}
 .journal .route{gap:16px 5%;margin:20px 0;align-items:flex-start}
 .journal .route .locator svg{letter-spacing:0;font-family:var(--serif);color:var(--accent)}
 .journal .locator svg>rect:first-child{fill:#121b19c9}
 .journal .locator svg [stroke="#dbe6dd"]{stroke:#eeeae333}
 .journal .locator svg [stroke="#345daf"]{stroke:#a4cce5}
 .journal .locator svg :is([stroke="#486963"],[stroke="#365656"]){stroke:#c4d4c9}
 .journal .locator svg :is(text[fill="#1d3636"],text[fill="#49655c"],g[fill="#49655c"]){fill:#f9f6ed}
 .journal .locator svg rect[rx]{stroke:#e4e4d7;stroke-width:1px}
 .journal .locator svg a:is(:hover,:focus-visible) rect{stroke:#ffcf8c;stroke-width:3px;fill:#923e24}
 .journal .locator small{font-size:12px;line-height:1.7;margin-top:10px}
 .journal .route ol{margin:0;padding-left:1.6em}
 .journal .route li{padding-block:6px}
 .journal .visit-key b{font-weight:400}
 .journal #overview li a small{color:var(--muted)}
 .journal article{margin-top:clamp(84px,12vw,184px);padding-top:0;position:relative}
 .journal article header{border-top:1px solid var(--rule);padding:24px 0 0;justify-content:space-between;gap:12px}
 .journal article header small{color:var(--muted);font-weight:400;letter-spacing:.16em}
 .journal article header small:before{height:1px;width:32px}
 .journal article header a{color:var(--muted);white-space:nowrap}
 .journal article .day-lead{margin:0 0 24px;padding:0;gap:0 14px;font-size:16px}
 .journal .day-lead :is(small,span){color:var(--muted)}
 .journal .day-lead a{font-weight:400;letter-spacing:.05em}
 .journal article section{grid-template-columns:clamp(95px,15%,136px) minmax(0,1fr);gap:3%;
   border-color:var(--rule);padding:clamp(22px,3vw,42px) 0}
 .journal article section:target{outline:none;background:#ffffff0a;border-radius:0;box-shadow:-8px 0 0 #ffffff0a,-9px 0 0 #ffffff80}
 .journal article section time{font:400 17px/1.95 var(--serif);letter-spacing:.045em;color:var(--accent)}
 .journal article section time small{font-size:13px;line-height:1.65}
 .journal article section p{max-width:660px;margin-top:.65em}
 .journal article section b{font-weight:400;font-size:1.2em;letter-spacing:.06em}
 .journal .landmark>div>b{box-shadow:none;font-size:1.45em}
 .journal .activity-pic{width:min(31%,210px);margin:5px 0 12px 5%}
 .journal .landmark .activity-pic{width:min(41%,318px)}
 .journal .landmark .activity-pic img{aspect-ratio:3/2}
 .journal .links{gap:4px 22px;margin-top:16px;line-height:2;color:var(--muted)}
 .journal article aside{margin:22px 0 0}
 .journal .daily-advice p{margin:.65em 0}
 .journal .daily-advice strong{font-weight:400}
 .journal .ledger{border-block:1px solid var(--rule);padding-block:22px}
 .journal .ledger p{border-color:var(--rule);padding-block:12px}
 .journal .ledger summary,.journal aside>b{font-weight:400}
 .journal article .ledger>b:first-child{font:400 19px/1.6 var(--ink);letter-spacing:.1em;filter:brightness(0) invert(.97)}
 .journal article[id^=site]{width:var(--page)}
 .journal article[id^=site]>:is(dl,.site-guide,.online,.links){max-width:660px}
 .journal article[id^=site]>a{font-size:14px}
 .journal article figure:not(:empty),.journal article.illustrated figure:not(:empty){
   float:none;width:min(100%,810px);margin:30px 0;gap:10px 14px;grid-template-columns:repeat(2,minmax(0,1fr))
 }
 .journal article figure>div:only-child{grid-column:1/-1}
 .journal article figure>div:only-child img{aspect-ratio:auto;height:auto;max-height:70svh;object-fit:contain;object-position:left center}
 .journal article figure>div:only-child.place-print{max-width:520px}
 .journal article figure .place-print small{border-radius:0;letter-spacing:0}
 .journal article figure small{line-height:1.7}
 .journal article dl{margin-top:28px;grid-template-columns:5em 1fr;gap:18px 24px}
 .journal article dt{color:var(--muted);font-weight:400;letter-spacing:.08em}
 .journal article dd{min-width:0}
 .journal .site-guide{border-color:var(--rule);padding:28px 0}
 .journal .site-guide h3{font-size:21px;font-weight:400;letter-spacing:.06em}
 .journal .site-guide ol{font-size:inherit}
 .journal .site-guide li{margin-block:16px}
 .journal .site-guide li::marker{font-weight:400}
}
/* A fixed fragment target restores keyboard focus without losing the page
   when the contents sheet is dismissed partway through a long itinerary. */
@media screen and (min-width:811px) and (min-height:500px){
 .journal .cover{z-index:1}
 .journal .cover>a.field-menu{position:fixed;justify-content:center;right:2.6%}
}
@media screen and (min-width:811px) and (max-width:1230px) and (min-height:500px){
 .journal .cover>a.field-menu{flex-direction:column-reverse;gap:4px;width:44px;right:calc(var(--inset) / 2 - 22px)}
}
@media screen and (min-width:940px){
 .journal article[id^=site] header small{position:absolute;right:calc(100% + 20px);writing-mode:vertical-rl;
   align-self:flex-start;font:400 17px/1.45 var(--serif);max-height:18em;letter-spacing:.12em}
 .journal article[id^=site] header small:before{display:none}
 .journal article[id^=site] header{justify-content:flex-end}
 .journal article[id^=site] h2{margin-top:-.85em;margin-right:5em}
}
@media screen and (max-width:810px){
 .journal[data-layout=field]{--inset:clamp(21px,5.4vw,44px)}
 .journal .field-edge{display:none}
 .journal nav.index div{grid-template-columns:1fr}
 .journal .field-strip a{width:24%}
 .journal .field-strip i{filter:blur(1px)}
}
@media screen and (max-width:670px){
 .journal[data-layout=field]{font-size:14px;line-height:2}
 .journal .cover,.journal .cover:has(>.card-credit){min-height:clamp(460px,81svh,786px);padding-inline:6%}
 .journal .cover .mast h1.field-columns{font-size:clamp(32px,min(11vw,6svh),48px)}
 .journal .cover .mast>span{max-width:26em;font-size:12px;letter-spacing:.05em}
 .journal .cover .mast>span:has(time){display:flex;align-items:center;justify-content:center;gap:0 1.1em;flex-wrap:wrap}
 .journal .cover .mast>span:has(time) i{display:none}
 .journal .cover .mast time{order:-1;flex-basis:100%}
 .journal .cover>a.field-menu{font-size:13px;gap:9px}
 .journal .field-strip{flex-wrap:wrap;gap:30px 10%;margin-block:70px 90px}
 .journal .field-strip a:first-child{width:64%;margin:0 25% 0 0}
 .journal .field-strip a:nth-child(2):not(:last-child){width:39%;margin:21% 0 0 0}
 .journal .field-strip a:last-child{width:40%}
 .journal .field-strip a:nth-child(2):last-child{margin:2% 0 0 auto;width:70%}
 .journal .field-strip a:nth-child(2):not(:last-child) .upright{right:auto;left:100%}
 .journal .field-strip a:first-child i{left:45%}
 .journal nav>b,.journal #overview h2,.journal>aside>b:first-child{font-size:23px}
 .journal nav.index div a{font-size:16px}
 .journal .route{gap:10px}
 .journal article section{grid-template-columns:minmax(0,1fr);gap:6px}
 .journal article section time{font-size:15px}
 .journal article section time small{margin-left:12px}
 .journal .landmark .activity-pic{float:none;display:block;width:100%;margin:10px 0 16px}
 .journal .activity-pic{width:34%}
 .journal article figure:not(:empty),.journal article.illustrated figure:not(:empty){gap:12px 6px}
 .journal article dl{grid-template-columns:4.6em 1fr;gap:14px}
}
${fieldJournalControls}
@media print{
 .journal .field-mist{display:none}
 .journal .cover:has(.field-mist){color:#111;background:white;min-height:0;padding:0 0 16px;border-bottom:1px solid #aaa}
 .journal .cover:has(.field-mist):after,.journal .cover:has(.field-mist)>small{display:none}
 .journal .cover:has(.field-mist) h1{color:inherit}
 .journal .cover .mast>span{margin-block:8px 0}
 .journal .cover .mast h1{font:400 24pt/1.4 var(--serif)}
 .journal .cover{min-height:60mm;padding:9mm}
 .journal .cover .mast time{font:inherit;white-space:nowrap}
 .journal .cover .field-brand{position:absolute;top:7mm;left:9mm;display:block;
   font:400 16pt/1.2 var(--ink);letter-spacing:.15em;filter:brightness(0) invert(1)}
 .journal .cover:has(.field-mist){display:block}
 .journal .cover:has(.field-mist) .field-brand{position:static;margin-bottom:7mm;filter:brightness(0)}
 .journal nav.index,.journal .wishlist,.journal .day-lead,.journal aside,.journal article .daily-advice{background:none;padding:0}
 .journal nav.index time,.journal article header small,.journal article section time{color:#334039;font-weight:400}
 .journal .index>b,.journal .wishlist>b,.journal>nav>b{font:400 15pt/1.5 var(--ink);letter-spacing:.12em}
 .journal .ledger{border-top:1px solid #818782;padding-top:3mm;break-inside:avoid}
 .journal>aside.ledger+nav:not(.wishlist):has(+article[id^=site]){break-before:auto;margin-top:7mm}
 .journal>nav:not(.index){background:none;padding:0}
 .journal article[id]{break-before:auto;padding-top:4mm}
 .journal article[id^=site],.journal article:has(>section):not(:has(>section~section)){break-inside:avoid}
 .journal article header,.journal article h2{break-after:avoid}
 .journal article figure{break-inside:auto}
 .journal article figure>div{break-inside:avoid}
 .journal article header{padding-top:3mm}
 .journal article h2{font-weight:400;letter-spacing:.05em;margin-block:2mm 3mm;font-size:17pt}
 .journal article :is(.day-lead,.route){margin-block:2mm}
 .journal article .daily-advice,.journal article .ledger{margin-block:2mm}
 .journal .ledger p,.journal article .daily-advice p{margin-block:0;padding-block:1mm}
 .journal article section{padding:3.5mm 0}
 .journal article figure small{font-size:8pt}
 .journal .cover,.journal img,.journal nav,.journal aside{border-radius:0}
 .journal[data-layout=field]{font-size:11pt;line-height:1.7}
}
`;

// The sandbox cannot see the host's motion preference. A standalone copy
// always follows the reading device's media query, never its author's setting.
export function fieldJournalStyle(reduceMotion=false){
  return reduceMotion?paperStyle:paperStyle+fieldJournalMotion;
}
