export {publicationArt} from './editionPlates';

export const publicationStyle=`
*{box-sizing:border-box}
:root{--ink:#182b32;--muted:#5b686a;--hair:#d7dfdd;--color:#20646e;--wash:#edf4f3;--paper:#fff;--signal:#b24821;--radius:15px;scroll-padding-top:5.1rem}
html{background:#f6f6f3}
body{margin:0;font:16px/1.87 -apple-system,BlinkMacSystemFont,"Segoe UI","PingFang SC","Noto Sans CJK SC","Microsoft YaHei",sans-serif;color:var(--ink);text-wrap:pretty;overflow-wrap:anywhere;font-variant-numeric:tabular-nums}
body.study{--color:#254fa5;--ink:#152b4e;--hair:#d6dfeb;--muted:#50637e;--signal:#2f58b1;--wash:#f0f5fe;background:#fff}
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
.briefing{background:#fbf8f5}
.briefing .cover{grid-template-columns:1.7fr 1fr;padding:clamp(32px,5vw,72px) 0;border-top:5px solid var(--color)}
.briefing .plate{border-radius:100vw 100vw 5px 5px}
.briefing .cover p{border-left:3px solid var(--signal);padding-left:16px;color:var(--ink);font-weight:550}
.briefing nav{background:#fbf8f5f5}
.management{background:#f1f6f3}
.management nav{background:#f1f6f3f5}
.management .cover{padding-block:40px}
.management h1{font-size:clamp(32px,4vw,50px)}
.management .plate{border-radius:8px}
.management .cover{grid-template-columns:1.65fr 1fr}
.management .cover h1{margin-bottom:17px}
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
.chart{margin:29px 0;padding:clamp(15px,3vw,28px) 0;border-block:1px solid var(--hair);break-inside:avoid}
.chart header{display:flex;flex-wrap:wrap;align-items:baseline;gap:6px 16px}
.chapter .chart h4{margin:0;font-size:clamp(17px,2vw,21px)}
.chart header span{margin-left:auto;color:var(--muted);font-size:13px;font-weight:500}
.plot{margin:18px auto 12px;max-width:720px;overflow:auto;scrollbar-width:thin}
.plot svg{min-width:0;overflow:visible}
.chart figcaption b,.chart figcaption small{display:block}
.chart figcaption b{font-weight:580;color:var(--ink);font-size:15px;margin-bottom:4px}
.chart details{margin-top:10px}
.chart summary{width:fit-content;cursor:pointer;color:var(--color);font-size:13px;font-weight:560}
.chart .scroll{max-width:720px;margin:12px auto}
.chart td:last-child,.chart th:last-child{text-align:right}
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
main{counter-reset:figure}
.chapter :is(figure.story,.chart){counter-increment:figure}
.chart header::before,.story figcaption::before{content:"图 " counter(figure,decimal-leading-zero);color:var(--color);font-size:13px;font-weight:630;white-space:nowrap}
.story figcaption::before{margin-right:14px}
.study main,.study nav>div,.study .end{width:min(1016px,89vw)}
.study nav{background:#fffffff5}
.study nav>div{gap:24px;min-height:47px}
.study nav a:first-child{display:flex;align-items:center;gap:10px;font-size:13px;color:var(--color)}
.study nav a:first-child:before{content:"";height:13px;width:13px;background:repeating-linear-gradient(117deg,var(--color) 0 2px,transparent 2px 4px)}
.study .cover{grid-template-columns:1.12fr 1fr;gap:4%;padding:clamp(30px,5vw,68px) 0}
.study .plate{border-radius:2px;aspect-ratio:1.42}
.study .cover .kicker{letter-spacing:.08em}
.study .kicker:before{background:#f68d52}
.study h1{font-size:clamp(32px,4.6vw,58px);font-weight:730;line-height:1.25;letter-spacing:-.03em;margin:18px 0 22px}
.study .cover time{display:inline;font-size:13px;margin-top:0}
.study .cover small{display:inline;font-size:13px;margin-left:12px;white-space:nowrap}
.abstract{display:grid;grid-template-columns:94px 1fr;gap:10px;align-items:baseline;padding:clamp(19px,3.1vw,32px) 0;border-top:2px solid var(--ink)}
.abstract>strong{color:var(--color);letter-spacing:.1em;font-size:14px}
.abstract p{font-size:clamp(17px,2vw,21px);line-height:1.82;font-weight:540;max-width:43em}
.study .chapter{margin:0;border-top:1px solid var(--hair);box-shadow:none;border-radius:0;padding:clamp(28px,4.7vw,54px) 0}
.study .chapter:target{outline:none;border-top-color:var(--signal)}
.study .chapter h2{gap:20px;margin-bottom:18px}
.study .chapter h2 span{font:italic 1.1em/1 Georgia,serif;letter-spacing:-.025em}
.study .chapter>p{color:#293e58}
.study .chapter strong{color:var(--ink)}
.study .chapter>.quote{background:transparent;border-left:0;position:relative;color:var(--color);padding:6px 0 6px 50px;margin:24px auto;max-width:37em}
.study .chapter>.quote:before{content:"“";font:66px/1 Georgia,serif;color:var(--color);position:absolute;left:0;top:0}
.study .chapter .scroll,.study .track li,.study .cues li{border-radius:5px}
.study .chart{border-top:0;border-bottom:0;margin:26px 0;padding:24px clamp(14px,3vw,38px);background:#f5f8fd;border-radius:6px}
.study .chart header{gap:6px 15px}
.study .chart figcaption{border-top:1px solid var(--hair);padding-top:14px}
.study .chart:has(figcaption:empty) figcaption{display:none}
.study .chart table{background:#fff}
.study .end{border-top:2px solid var(--ink)}
.briefing .chapter{border-radius:5px;box-shadow:0 1px 3px #56335b0c;padding:clamp(24px,4.4vw,58px)}
.briefing .chapter h2{border-bottom:1px solid var(--hair);padding-bottom:17px}
.briefing .chapter>p:first-of-type{font-size:1.1em;font-weight:560;line-height:1.82}
.management .chapter{margin-left:16px;border-radius:8px;box-shadow:none;padding:clamp(24px,4.1vw,44px)}
.management .chapter:before{content:"";position:absolute;left:-16px;top:0;bottom:-22px;border-left:2px solid #aacbbc}
.management .chapter:last-of-type:before{bottom:calc(100% - 38px)}
.management .chapter:after{content:"";position:absolute;left:-21px;top:31px;width:8px;height:8px;background:var(--color);border:2px solid #f1f6f3;border-radius:50%}
.management .chapter h2 span{font-size:16px;font-weight:650;color:var(--color)}
@media(max-width:740px){
body{font-size:15px}.cover,.briefing .cover,.management .cover{grid-template-columns:1fr;gap:22px}.cover figure svg,.cover figure img{aspect-ratio:1.85;object-fit:cover}
nav>div{gap:18px;min-height:48px}.chapter{margin-bottom:14px}.scroll{margin-right:-8px}td,th{padding:12px}
}
@media(max-width:660px){
.study main,.study nav>div,.study .end{width:90vw}
.study .cover{grid-template-columns:1fr;gap:26px}
.study .cover figure .plate{aspect-ratio:2.1}
.study h1{margin:12px 0}
.study nav>div{gap:18px;min-height:42px;mask-image:linear-gradient(to right,#000 calc(100% - 12px),transparent);padding-right:12px}
.abstract{grid-template-columns:1fr;gap:6px}
.study .chart{margin-inline:-2vw;padding:16px}
.study .chapter h2{gap:13px}
.study .chapter>.quote{padding-left:31px}
.study .chapter>.quote:before{font-size:46px}
}
@media print{
@page{margin:17mm 14mm;size:A4}
*{-webkit-print-color-adjust:exact;print-color-adjust:exact}nav,.end a{display:none}
html,.chapter{background:white}.chapter{box-shadow:none;border-radius:0;outline:none!important;padding:18px 0;margin:0}
main,.end{width:auto}.cover,.briefing .cover,.management .cover,.study .cover{grid-template-columns:1.6fr 1fr;padding:10px 0 23px;gap:6%;border-bottom:1px solid var(--hair)}
.cover p{font-size:11pt}h1,.management h1{font-size:23pt}
.chapter h2{font-size:17pt}.chapter h3,.quote{font-size:13pt}table,.cues li,.track li,th{font-size:9pt}
body{font-size:10.5pt}h1,h2,h3,h4,h5,h6{break-after:avoid}
.study .chapter,.management .chapter,.briefing .chapter{padding:16px 0 8px;margin:0;box-shadow:none}
.study h1{font-size:25pt}.abstract{padding:14px 0}.abstract p{font-size:12pt}
.study main,.study .end{width:auto}.study .chart,.chart{margin:15px 0;padding:12px}
.chart details:not([open]),.management .chapter:after,.management .chapter:before{display:none}
.plot{overflow:visible;margin:10px auto;max-width:153mm}
figure,tr,li,.quote,.cover{break-inside:avoid}.scroll{overflow:visible}td,th,td:first-child{min-width:0;padding:7px}
}
`;
