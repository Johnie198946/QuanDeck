// A slide has 10 seconds of travel, including a 2.4 second dissolve.
// Generate both timings once. Images and their own captions share one clock.
function sequence(count:2|3){
  const zoom=10,fade=2.4,step=zoom-fade,total=step*count;
  const at=(t:number)=>Number((t*100/total).toFixed(4))+'%';
  return `
  .journal .cover:has(.field-frames[data-count="${count}"]){
    --cycle:${total}s;--step:${step}s;--mix:field-mix-${count};--pan:field-pan-${count};--credit:field-credit-${count}
  }
  @keyframes field-mix-${count}{
    0%,${at(zoom)},100%{opacity:0}
    ${at(fade)},${at(step)}{opacity:1}
  }
  @keyframes field-pan-${count}{
    0%{transform:scale(1.15)}
    ${at(zoom)},100%{transform:scale(1)}
  }
  @keyframes field-credit-${count}{
    0%,${at(fade/2)},${at(step+fade/2)},100%{opacity:0;visibility:hidden}
    ${at(fade/2+.32)},${at(step+fade/2-.32)}{opacity:1;visibility:visible}
  }`;
}

// Scroll animation is progressive enhancement. Newer engines can play a
// timed entrance exactly once. Others follow scroll progress or stay static.
const effects=[
  ['.note-body>p,.journal .note-body>.quote,.journal article .day-lead,.journal article dl,.journal article .daily-advice,.journal .site-guide','field-rise','1.8s'],
  ['.note-body>:is(h1,h2,h3),.journal article h2,.journal nav>b,.journal #overview h2,.journal>aside>b:first-child','field-ink','1.2s'],
  ['.field-strip img,.journal article figure>div,.journal .note-body figure.story,.journal .landmark .activity-pic','field-title','3s'],
  ['.field-strip span','field-ink','2.4s'],
  ['.field-strip i','field-number','1.6s']
].map(([selectors,name,duration])=>{
  const rule='.journal '+selectors;
  return `
  @supports(animation-timeline:view()){
    ${rule}{animation:${name} linear both;animation-timeline:view();animation-range:entry 0% entry 72%}
  }
  @supports(timeline-trigger:--appear view()) and (animation-trigger:--appear play-once){
    ${rule}{
      animation:${name} ${duration} ease-out var(--stagger,0s) both;
      timeline-trigger:--appear view() entry 2% exit 100%;trigger-scope:--appear;animation-trigger:--appear play-once
    }
  }`;
}).join('\n');

// This document is also a standalone offline file. Use a fragment for the
// drawer, native checkboxes for motion and no JavaScript in the publication.
export const fieldJournalControls=`
.journal .field-pause,.journal .field-drawer,.journal .cover [data-shot]:not([data-shot="0"]){display:none}
.journal .cover .field-frames{position:absolute;inset:0;max-width:none;z-index:-2;overflow:hidden}
.journal .field-frames>div{position:absolute;inset:0}
.journal .field-frames>div img{z-index:auto}
@media screen{
 .journal .field-frames{mask-image:linear-gradient(#000 80%,transparent)}
 .journal .field-drawer{
   display:block;position:fixed;inset:0;z-index:5;visibility:hidden;pointer-events:none;
   color:#f8f7f4;outline:none;text-align:left
 }
 .journal .field-drawer:target{visibility:visible;pointer-events:auto}
 html:has(.field-drawer:target){overflow:hidden}
 .journal:has(.field-drawer:target)>:not(.field-drawer){interactivity:inert}
 .journal .field-shade{position:absolute;inset:0;background:#000a;opacity:0}
 .journal .field-drawer:target .field-shade{opacity:1}
 .journal .field-sheet{
   --shift:clamp(30px,4.2vw,72px);position:absolute;right:0;top:0;bottom:0;width:min(93%,clamp(336px,38vw,530px));
   padding:clamp(76px,13vh,134px) var(--shift) 68px;background:#050505;overflow:auto;overscroll-behavior:contain;
   transform:translateX(100%);opacity:0
 }
 .journal .field-drawer:target .field-sheet{transform:translateX(0);opacity:1}
 .journal .field-sheet a{text-decoration:none;font-weight:400}
 .journal .field-sheet>a:not(.field-close){
   display:flex;align-items:center;justify-content:space-between;font:400 clamp(20px,2.35vw,27px)/1.6 var(--title);
   padding:9px 0;letter-spacing:.13em
 }
 .journal .field-summary span{font:18px var(--serif)}
 .journal .field-days{margin-top:26px;border-top:1px solid var(--rule);padding-top:16px}
 .journal .field-days a{display:grid;grid-template-columns:4.45em 1fr;align-items:baseline;gap:12px;padding:10px 0;line-height:1.5}
 .journal .field-days time{letter-spacing:.05em;font-size:13px;color:var(--muted)}
 .journal .field-days a small{font-size:12px;line-height:1.7;margin-top:6px}
 .journal .field-close{position:absolute;top:clamp(15px,4vh,50px);right:calc(var(--shift) - 9px);
   width:44px;height:44px;display:grid;place-items:center}
 .journal .field-close path{transform-origin:center;transform-box:fill-box}
 .journal .field-drawer:target .field-close path:first-child{transform:translateY(7px) rotate(-45deg)}
 .journal .field-drawer:target .field-close path:nth-child(2){opacity:0}
 .journal .field-drawer:target .field-close path:last-child{transform:translateY(-7px) rotate(45deg)}
}
`;

export const fieldJournalMotion=`
@media screen and (prefers-reduced-motion:no-preference){
 ${sequence(2)}
 ${sequence(3)}
 @keyframes field-lens{from{transform:scale(1.15)}to{transform:scale(1)}}
 @keyframes field-title{from{opacity:.06;filter:blur(15px)}to{opacity:1;filter:blur(0)}}
 @keyframes field-ink{from{opacity:.12;filter:blur(10px)}to{opacity:1;filter:blur(0)}}
 @keyframes field-appear{from{opacity:.1}to{opacity:1}}
 @keyframes field-rise{from{opacity:.12;transform:translateY(15px)}to{opacity:1;transform:translateY(0)}}
 @keyframes field-number{from{opacity:.06;filter:blur(6px)}55%{opacity:.32;filter:blur(3px)}to{opacity:.78;filter:blur(0)}}
 .journal .cover .field-mist,.journal .cover>img,.journal .cover>.journal-art{animation:field-lens 10s linear infinite alternate}
 .journal .cover [data-shot="1"]{--slot:1}
 .journal .cover [data-shot="2"]{--slot:2}
 .journal .cover .field-frames>[data-shot],.journal .cover>a.field-caption[data-shot]{
   display:block;animation:var(--mix) var(--cycle) ease-in-out calc(var(--slot,0) * var(--step)) infinite both
 }
 /* Both pictures reach equal weight exactly when the place link changes.
    Blend inside the image group so the dark backing never flashes through. */
 .journal .field-frames{isolation:isolate}
 .journal .field-frames>[data-shot]{mix-blend-mode:plus-lighter}
 .journal .cover .field-frames>[data-shot] img{
   animation:var(--pan) var(--cycle) linear calc(var(--slot,0) * var(--step)) infinite both
 }
 .journal .cover>a.field-caption[data-shot]{animation-name:var(--credit)}
 .journal .cover>a.field-caption:is(:hover,:focus-visible){opacity:1!important}
 .journal .cover .field-pause{
   position:absolute;display:grid;place-items:center;left:calc(var(--g) - 13px);bottom:14px;
   width:44px;height:44px;cursor:pointer;color:#fff
 }
 .journal .field-pause input{position:absolute;inset:0;width:100%;height:100%;opacity:0;margin:0;cursor:pointer}
 .journal .field-pause span{width:10px;height:13px;margin:0;pointer-events:none;border-inline:2px solid currentColor;
   opacity:.85;filter:drop-shadow(0 1px 3px #0008)}
 .journal .field-pause input:checked+span{border:0;width:12px;background:currentColor;clip-path:polygon(5% 0,100% 50%,5% 100%)}
 .journal .field-pause:has(:focus-visible){outline:1px solid #fff;outline-offset:-4px}
 .journal .cover:has(.field-pause input:checked,.field-caption:focus-visible,.field-caption:hover) :is(.field-mist,.journal-art,img,[data-shot]),
 .journal:has(.field-drawer:target) .cover :is(.field-mist,.journal-art,img,[data-shot]){animation-play-state:paused}
 .journal .mast h1{animation:field-title 4s cubic-bezier(.2,.65,.28,1) .18s both}
 .journal .mast>span{animation:field-rise 1.8s ease-out .55s both}
 .journal .cover .field-brand,.journal .field-menu,.journal .field-edge{animation:field-appear 2s ease-out both}
 .journal .field-drawer{transition:visibility 0s linear .7s}
 .journal .field-drawer:target{transition-delay:0s}
 .journal .field-sheet{transition:transform .7s ease,opacity .7s ease}
 .journal .field-shade{transition:opacity .7s ease}
 .journal .field-close path{transition:transform .3s ease-in-out,opacity .3s ease-in-out}
 .journal .field-drawer:target .field-close path{transition-delay:.24s}
 .journal a:not(.field-shade),.journal .field-pause span{transition:opacity .3s ease,color .3s ease}
 .journal a:not(.field-shade):hover{opacity:.74}
 .journal .field-strip a:hover{opacity:1}
 .journal .field-strip img,.journal .activity-pic img,.journal article figure img{transition:filter .5s ease,scale 1.25s ease}
 .journal :is(.field-strip,article figure) a:is(:hover,:focus-visible) img,.journal .activity-pic:is(:hover,:focus-visible) img{
   scale:1.025;filter:brightness(1.08)
 }
 .journal .field-strip a:first-child img{transform-origin:left center}
 .journal .field-strip a:last-child img{transform-origin:right center}
 .journal .note-body>p:nth-of-type(2){--stagger:.5s}
 .journal .note-body>p:nth-of-type(3){--stagger:1s}
 .journal .field-strip span{--stagger:1s}
 .journal .field-strip i{--stagger:1.5s}
 .journal .field-strip a:nth-child(2) i{--stagger:2s}
 .journal .field-strip a:nth-child(3) i{--stagger:2.5s}
 ${effects}
 .journal .field-strip a:focus-visible :is(img,span,i),.journal article:target :is(h2,.day-lead),
 .journal #overview:target h2,.journal nav:target>b,.journal section:target .activity-pic,
 .journal :is(figure,.site-guide,.activity-pic):focus-within{animation:none}

}
`;
