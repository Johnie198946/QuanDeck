// Standalone document CSS is shared by the reader and the offline file.
export const journalStyle=`
.journal{--accent:#305f56;--paper:#f3f6f0;--serif:Georgia,"Songti SC","Noto Serif CJK SC",serif}
.journal .mast span{letter-spacing:.04em;line-height:1.65;font-size:clamp(12px,1.6vw,15px);text-wrap:balance}
.journal .cover h1{overflow-wrap:anywhere}
.journal .index .map-link{display:inline-block;float:right;border:0;font-size:13px;padding:0;color:var(--accent);font-weight:550}
.journal nav.index a small{display:block;line-height:1.6;font-size:13px;margin-top:4px;font-weight:400}
.journal nav.index div a{font-weight:610;line-height:1.5}
.journal .wishlist{display:flex;gap:12px;flex-wrap:wrap;align-items:baseline;font-size:14px;background:var(--paper)}
.journal .wishlist b{color:var(--accent);font-size:15px}
.journal #overview{display:block}
.journal #overview h2{font:700 23px/1.4 var(--serif)}
.journal .visit-key li{padding:0}
.journal .visit-key li+li{border-top:1px solid var(--rule,#dce2df)}
.journal .visit-key a{display:flex;align-items:center;justify-content:space-between;gap:8px;min-height:44px}
.journal .visit-key b{font-size:15px;font-weight:600}
.journal .visit-key small{flex:none;font-size:12px;color:#52635e}
.journal .locator{container-type:inline-size}
@container (max-width:445px){.journal .locator .tap-pin{transform:scale(1.65)}}
.journal .locator svg a:focus-visible rect{stroke:#172d2c;stroke-width:3px}
.journal .day-lead{display:flex;align-items:baseline;gap:4px 12px;flex-wrap:wrap;background:var(--paper);color:var(--accent);margin:0 0 22px;padding:14px 18px;border-radius:8px;break-inside:avoid}
.journal .day-lead a{text-decoration:none;color:inherit;font-weight:620}
.journal .day-lead a:hover{text-decoration:underline}
.journal .day-lead small{font-size:12px;letter-spacing:.1em;color:inherit}
.journal .landmark>div>b{color:var(--accent);box-shadow:inset 0 -.43em var(--paper)}
.journal section>*{min-width:0}
.journal article .daily-advice{background:var(--paper)}
.journal article .daily-advice p{display:grid;grid-template-columns:auto 1fr;gap:12px;align-items:baseline}
.journal article .daily-advice strong{color:var(--accent);font-size:.85em;letter-spacing:.06em}
.journal .cover :is(.silk,.reel,.print){position:relative;width:100%;max-width:none;overflow:hidden;isolation:isolate}
.journal .cover :is(.silk,.reel,.print)>small{font-size:11px;position:absolute;bottom:8px;right:10px;padding:2px 8px;color:#fff;background:#102630a8;border-radius:5px;max-width:92%}
.journal .cover .mast{max-width:100%}
.journal .cover a.keepsake{inset:9% auto auto 6%;display:block;width:clamp(88px,22%,196px);background:#fffefa;color:#274544;
  border-radius:3px;padding:clamp(4px,.7vw,8px);box-shadow:0 5px 14px #1c24262e;transform:rotate(-5deg)}
.journal .cover .keepsake img{position:static;display:block;width:100%;height:auto;aspect-ratio:3/2;object-fit:cover}
.journal .cover .keepsake span{display:block;color:inherit;font-size:clamp(11px,1.4vw,14px);margin:5px 0 0;text-align:center;
  white-space:nowrap;overflow:hidden;text-overflow:ellipsis;letter-spacing:0}
.journal[data-layout=zen] .cover a.keepsake{transform:none;border-radius:90px 90px 0 0;width:clamp(75px,25%,148px)}
.journal[data-layout=zen] .keepsake img{aspect-ratio:4/5;border-radius:90px 90px 0 0}
.journal[data-layout=rail] .cover a.keepsake{inset:12% 4% auto auto;transform:rotate(4deg)}
.journal[data-layout=island] .cover:has(.keepsake){padding-top:clamp(135px,22vw,208px)}
.journal[data-layout=island] .cover:has(.keepsake) .postmark{top:10%}
.journal .day-route{display:inline-block;color:var(--accent);font-size:14px;margin:0 0 14px}
.journal .stop-links{flex:1 1 205px;align-self:flex-start;min-width:0}
.journal .stop-links summary{cursor:pointer;font-size:14px;padding:8px 0;color:var(--accent)}
.journal .route:has(.stop-links) .locator{max-width:408px}
.journal[data-layout=field] .cover{padding-bottom:clamp(34px,5vw,62px)}
.journal[data-layout=field] .cover h1{letter-spacing:.01em}
.journal[data-layout=field] .cover .mast:before{display:block;content:"";width:32px;border-top:3px solid;margin-bottom:14px}
.journal[data-layout=island]{background:#fffaf0;color:#143f4d;--accent:#11655e;--paper:#e3f4e9}
.journal[data-layout=island] .cover{border-radius:25px;background:#299d99;min-height:clamp(278px,42vw,406px);padding:clamp(16px,3.5vw,38px) 4% 34px;align-items:flex-end}
.journal[data-layout=island] .cover:after{background:linear-gradient(45deg,#07566982,transparent 48%)}
.journal[data-layout=island] .cover .mast{background:#fff9e7;border-radius:20px 20px 20px 4px;box-shadow:0 5px #12697548;padding:16px 22px;color:#174e56;max-width:72%;transform:rotate(-1.4deg)}
.journal[data-layout=island] .mast h1{font:800 clamp(25px,4.4vw,44px)/1.3 "Hiragino Maru Gothic ProN","PingFang SC",sans-serif;color:#174e56}
.journal[data-layout=island] .mast span{font-size:12px;margin-bottom:5px;color:#176960;letter-spacing:.02em}
.journal .postmark{position:absolute;right:5%;top:9%;display:grid;place-content:center;text-align:center;width:73px;height:73px;border-radius:50%;transform:rotate(14deg);font:700 12px/1.25 Georgia;color:#883f29;border:3px double;background:#ffde7fdf;outline:1.5px dashed;outline-offset:4px}
.journal .cover:has(>a) .postmark{top:26%}
.journal .cover:has(>.card-credit) .postmark{display:none}
.journal[data-layout=island] nav.index{background:none;padding:0}
.journal[data-layout=island] nav.index div{grid-template-columns:repeat(auto-fit,minmax(min(100%,217px),1fr));gap:14px}
.journal[data-layout=island] nav.index div a{display:block;position:relative;border:0;outline:1px dashed #ebac78;outline-offset:-6px;border-radius:14px;padding:18px;background:#ffecd4;color:#753722}
.journal[data-layout=island] nav.index div a:nth-child(3n+2){background:#d9f2ed;color:#15544f;outline-color:#69b9ae}
.journal[data-layout=island] nav.index div a:nth-child(3n){background:#ffe4e2;color:#853c38;outline-color:#d99692}
.journal[data-layout=island] nav.index div a time{display:block;margin-bottom:5px;color:inherit}
.journal[data-layout=island] nav.index div a small{color:inherit}
.journal[data-layout=island] article header{border-top:2px dashed #83b3a8}
.journal[data-layout=island] article h2{font-family:inherit}
.journal[data-layout=island] section time{width:max-content;max-width:100%;height:max-content;border-radius:12px;background:#e0f3ee;padding:5px 9px;font-size:13px}
.journal[data-layout=island] .activity-pic{border:5px solid white;box-shadow:0 2px 9px #4b47342a;transform:rotate(2deg)}
.journal[data-layout=island] .activity-pic img{border-radius:2px}
.journal[data-layout=zen]{background:#f9f8f1;--accent:#90412d;--paper:#f0eee3;color:#293d38;font-family:var(--serif)}
.journal[data-layout=zen] .cover{border-radius:0;background:#f0efe7;display:grid;grid-template-columns:minmax(0,1fr) minmax(130px,27%);align-items:stretch;min-height:0;padding:0;color:#2c453d}
.journal[data-layout=zen] .cover:after,.journal[data-layout=rail] .cover:after,.journal[data-layout=film] .cover:after{display:none}
.journal[data-layout=zen] .silk{min-height:clamp(292px,43vw,422px)}
.journal[data-layout=zen] .mast{display:flex;flex-direction:column-reverse;justify-content:space-between;align-items:center;padding:28px 12px;gap:18px}
.journal[data-layout=zen] .mast h1{writing-mode:vertical-rl;text-orientation:upright;max-height:8em;max-width:100%;font-size:clamp(21px,3.6vw,37px);letter-spacing:.12em;color:#203d37}
.journal[data-layout=zen] .mast h1:after{content:"旅";font-size:12px;padding:5px 1px;background:#a4452b;color:#fff;display:inline-block;vertical-align:middle;margin-top:12px;border-radius:2px}
.journal[data-layout=zen] .mast span{margin:0;text-align:center;font-size:12px;color:#655345}
.journal[data-layout=zen] .mast:has(h1.long) h1{writing-mode:horizontal-tb;letter-spacing:0;font-size:21px;max-height:none}
.journal[data-layout=zen] nav.index{background:transparent;padding:0;margin-block:36px}
.journal[data-layout=zen] nav.index div{display:block}
.journal[data-layout=zen] nav.index div a{gap:32px;padding:14px 0}
.journal[data-layout=zen] nav.index div a span{flex:1;display:flex;align-items:baseline;flex-wrap:wrap;justify-content:space-between;gap:0 20px}
.journal[data-layout=zen] .chapter-title{display:flex;justify-content:space-between;gap:0 26px;flex-wrap:wrap;align-items:baseline}
.journal[data-layout=zen] .day-lead{padding:0;background:none}
.journal[data-layout=zen] .landmark>div>b{box-shadow:none}
.journal[data-layout=zen] .activity-pic img,.journal[data-layout=zen] .locator svg,.journal[data-layout=zen] aside{border-radius:0}
.journal[data-layout=zen] article section{padding:1.45em 0;border-bottom-color:#d5d9d1}

.journal[data-layout=rail]{background:#faf8f2;--paper:#f5e9e6;--accent:#9a4c43;color:#304953}
.journal[data-layout=rail] .cover{background:#fff;display:block;min-height:0;overflow:visible;padding:clamp(10px,2.3vw,21px);box-shadow:1px 4px 14px #5c493220;color:#314756;border-radius:3px;margin:24px 1% 32px;transform:rotate(-.65deg)}
.journal[data-layout=rail] .cover:before{content:"";position:absolute;left:40%;top:-10px;width:20%;height:24px;background:#e7c79bba;transform:rotate(2deg);z-index:1}
.journal[data-layout=rail] .print{height:clamp(168px,33vw,294px)}
.journal[data-layout=rail] .mast{text-align:center;padding:22px 10px 10px;display:flex;flex-direction:column-reverse;gap:8px}
.journal[data-layout=rail] .mast h1{font-size:clamp(26px,4.1vw,42px);color:#384a4d;letter-spacing:.09em}
.journal[data-layout=rail] .mast span{color:#6c5753;margin:0}
.journal[data-layout=rail] nav.index{background:#e5eeed;border-radius:5px;padding:18px}
.journal[data-layout=rail] nav.index div{gap:0 22px}
.journal[data-layout=rail] nav.index div a{border-top:1px dashed #b0c8c6;font-weight:520}
.journal[data-layout=rail] nav.index div time{color:#2a5b67;background:#ffffffc9;padding:3px 7px;border-radius:5px}
.journal[data-layout=rail] article header{border-top:1px dashed #acb9b7}
.journal[data-layout=rail] .notebook{padding-left:23px;border-left:1px solid #c0d1cf;margin:0 0 32px 6px}
.journal[data-layout=rail] .notebook section{position:relative;border-bottom:none;line-height:30px}
.journal[data-layout=rail] .notebook section>div{background:repeating-linear-gradient(transparent 0 29px,#e7e5dc 29px 30px)}
.journal[data-layout=rail] .notebook section p{margin:0}
.journal[data-layout=rail] .notebook section:before{content:"";width:10px;height:10px;position:absolute;top:27px;left:-31px;border-radius:50%;background:#fdfbf5;border:2px solid #75a0a0}
.journal[data-layout=rail] .notebook section.landmark:before{background:#ca7463;border-color:#ca7463}
.journal[data-layout=film]{--accent:#96441c;--paper:#f2ede4;background:#faf9f6;color:#252321}
.journal[data-layout=film] .cover{display:block;background:#1c1c1e;padding:14px;min-height:0;border-radius:2px;color:#fff9ee}
.journal[data-layout=film] .reel{height:clamp(182px,34vw,332px);border-block:11px solid transparent}
.journal[data-layout=film] .cover:before,.journal[data-layout=film] .reel:before{content:"";display:block;height:8px;background:repeating-linear-gradient(90deg,#e0caa5 0 11px,transparent 11px 25px)}
.journal[data-layout=film] .reel:before{position:absolute;inset:auto 0 0;transform:translateY(15px)}
.journal[data-layout=film] .mast{display:flex;justify-content:space-between;flex-direction:row-reverse;gap:12px 28px;flex-wrap:wrap;align-items:baseline;padding:20px 12px 10px;border-top:1px solid #4d4943}
.journal[data-layout=film] .mast h1{font-size:clamp(25px,4vw,45px);font-family:inherit;font-weight:650;flex:1 1 44%}
.journal[data-layout=film] .mast span{font-family:ui-monospace,monospace;color:#ffc379;font-size:12px;flex:1 1 148px}
.journal[data-layout=film] nav.index{background:none;padding:0;border-radius:0}
.journal[data-layout=film] nav.index div{grid-template-columns:repeat(auto-fit,minmax(min(100%,190px),1fr));gap:1px;background:#555}
.journal[data-layout=film] nav.index div a{display:block;padding:18px;background:#232325;color:#fdf8f1;border:0}
.journal[data-layout=film] nav.index div time{display:block;color:#ffc58b;letter-spacing:.09em;margin-bottom:8px;font-family:ui-monospace,monospace}
.journal[data-layout=film] nav.index div small{color:#dbd4c9}
.journal[data-layout=film] article header{border-top:3px solid #212127}
.journal[data-layout=film] article h2{font-family:inherit;letter-spacing:0}
.journal[data-layout=film] .frames section:has(.activity-pic){grid-template-columns:1fr;padding:22px 0}
.journal[data-layout=film] .frames .activity-pic{display:block;width:100%;float:none;margin:0 0 12px;border-block:12px solid #232325}
.journal[data-layout=film] .frames .activity-pic img{aspect-ratio:2.35;border-radius:0}
.journal[data-layout=film] .frames section.landmark time{color:var(--accent)}
@media(max-width:500px){
 .journal .index .map-link{float:none;display:inline-block;margin-left:16px}
 .journal[data-layout=island] .cover .mast{padding:12px;max-width:88%}
 .journal[data-layout=island] .cover .postmark{width:48px;height:48px;font-size:9px;right:7%;top:10%}
 .journal[data-layout=island] .cover:has(>a) .postmark{display:none}
 .journal[data-layout=zen] .cover{grid-template-columns:minmax(0,1fr) 114px}
 .journal[data-layout=zen] .silk{min-height:230px}
 .journal[data-layout=zen] .mast{padding:16px 6px}
 .journal[data-layout=film] .mast{flex-direction:column-reverse;padding:12px 4px 4px}
 .journal[data-layout=film] .mast h1,.journal[data-layout=film] .mast span{flex:auto}
 .journal[data-layout=rail] .notebook{padding-left:16px}
 .journal[data-layout=rail] .notebook section:before{left:-24px}
}
@media print{
 .journal{background:white!important;print-color-adjust:exact;-webkit-print-color-adjust:exact}
 .journal .cover,.journal .mast{transform:none!important}
 .journal .index a,.journal .day-lead,.journal .cover{break-inside:avoid}
 .journal .index .map-link{display:none}
 .journal .day-route{display:none}
 .journal .cover a.keepsake{display:block}
 .journal .stop-links summary{display:none}
 .journal .stop-links::details-content{content-visibility:visible}
 .journal article h2,.journal .chapter-title,.journal .site-guide h3{break-after:avoid}
 .journal .site-guide{padding-block:10px}
 .journal .links{break-before:avoid;break-inside:avoid}
 /* Start the directory with the first destination. Keep the unscheduled list on the cover. */
 .journal>nav:not(.wishlist):has(+article[id^=site]){break-before:page;break-after:avoid;margin-top:0}
 .journal>nav:not(.wishlist)+article[id^=site]{break-before:auto}
}
`;
