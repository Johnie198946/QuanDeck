// Static files cannot depend on the client's stylesheet or interactive controls.
// Keep selectors inside the card so each publication retains its own typography.
export const sentencePrintStyle=`
.note-card.np-apricot{--ink:#ad4c24}.note-card.np-blue{--ink:#355fb0}.note-card.np-iris{--ink:#7155ac}
.note-card.np-rose{--ink:#aa4964}.note-card.np-honey{--ink:#98601c}
.note-card[data-template]{
 --rule:color-mix(in srgb,var(--ink) 13%,transparent);--dim:#696968;
 container-type:inline-size;display:block;min-width:0;width:100%;margin:1.15em 0;
 padding:18px 20px;border:1px solid var(--rule);border-radius:17px;background:#fafafa;
 background:linear-gradient(115deg,color-mix(in srgb,var(--ink) 6%,white),color-mix(in srgb,var(--ink) 2%,white));
 font:400 15px/1.7 -apple-system,BlinkMacSystemFont,"PingFang SC",system-ui,sans-serif;
 font-variant-numeric:tabular-nums;letter-spacing:normal;text-align:start;color:#1e1e1e;white-space:normal;overflow-wrap:anywhere;break-inside:avoid
}
.note-card :where(div,span){min-width:0}
.note-card b{font-size:inherit}
.note-card .np-head{display:flex;align-items:center;gap:8px;min-height:25px;margin-bottom:11px;font-size:13px}
.note-card .np-head svg{width:16px;height:16px;flex:none;color:var(--ink)}
.note-card .np-head span,.note-card .np-credit{font-size:12px;color:var(--dim)}
.note-card .np-face{display:grid;grid-template-columns:minmax(0,1fr);gap:8px}
.note-card .np-title{font-size:clamp(17px,4.3cqi,20px);line-height:1.45;font-weight:620}
.note-card .np-meta{font-size:13px;color:var(--dim)}
.note-card .np-accent,.note-card .np-sum{color:var(--ink);font-weight:600}
.note-card .np-bar{display:grid;align-items:center;grid-template-columns:30px 1fr auto;gap:9px;font-size:13px}
.note-card .np-bar>div,.note-card .np-stack{background:var(--rule);height:12px;border-radius:6px;overflow:hidden;display:flex}
.note-card .np-bar i,.note-card .np-stack i,.note-card .np-numbers span:before{display:block;background:var(--ink)}
.note-card .np-bar:has(+.np-bar) i{opacity:.5}
.note-card .np-bar b{font-size:17px}
.note-card .np-numbers,.note-card .np-numbers span{display:flex;align-items:center;flex-wrap:wrap;gap:6px 16px;font-size:13px}
.note-card .np-numbers span{gap:5px}
.note-card .np-numbers span:before{content:"";width:8px;height:8px;border-radius:50%}
.note-card :is(.np-stack,.np-numbers)>:nth-child(3n+2){--ink:#d4893a}
.note-card :is(.np-stack,.np-numbers)>:nth-child(3n){--ink:#59a38b}
.note-card .np-tasks>div{min-height:36px;padding:7px 0 7px 26px;text-indent:-26px;line-height:1.6}
.note-card .np-tasks>div:first-letter{font-size:16px;color:var(--ink)}
.note-card .np-tasks>[data-done=true]{color:var(--dim);text-decoration:line-through}
.note-card .np-trail{display:grid;grid-template-columns:fit-content(37%) 12px minmax(0,1fr) auto;column-gap:12px;font-size:14px}
.note-card .np-trail>div{display:grid;grid-template-columns:subgrid;grid-column:1/-1;padding-block:8px;line-height:1.6;position:relative}
.note-card .np-trail span{color:var(--dim);font-size:13px}
.note-card .np-trail strong{font-weight:550}
.note-card .np-trail i{width:9px;height:9px;display:block;margin-top:7px;border:2px solid var(--ink);border-radius:50%;background:white}
.note-card .np-trail>div:not(:last-child)>i:after{content:'';position:absolute;top:25px;bottom:-14px;margin-left:2px;border-left:1px dashed currentColor;opacity:.25}
.note-card .np-pass{display:grid;grid-template-columns:1fr minmax(26%,76px) 1fr;gap:10px;align-items:center;padding-bottom:10px;border-bottom:1px dashed var(--rule)}
.note-card .np-pass b{display:block;font-size:clamp(18px,7cqi,27px);line-height:1.4}
.note-card .np-pass>div:nth-child(2){text-align:center;color:var(--ink);font-size:13px}
.note-card .np-pass svg{display:block;margin:auto;width:17px;height:17px}
.note-card .np-pass>div:last-child{text-align:end}
.note-card .np-place,.note-card .np-sample,.note-card .np-sum,.note-card .np-prices>div{display:flex;align-items:center;gap:14px}
.note-card .np-place svg{flex:none;color:var(--ink);width:50px;height:52px;background:var(--rule);padding:13px;border-radius:14px}
.note-card .np-sample b{color:var(--ink);font-size:26px;white-space:nowrap}
.note-card .np-sample b span{font-size:13px}
.note-card .np-sum,.note-card .np-prices>div{justify-content:space-between;padding-block:4px}
.note-card .np-voice{display:flex;align-items:baseline;flex-wrap:wrap;gap:12px;font-size:17px}
.note-card .np-voice:before{content:'“';color:var(--ink);font:42px/.8 Georgia,serif}
.note-card .np-change{color:var(--dim)}.note-card .np-change b{color:#222}
.note-card .np-pair{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,180px),1fr));gap:10px}
.note-card .np-pair>div{display:grid;align-content:start;gap:6px;padding:12px;border:1px solid var(--rule);border-radius:12px;background:white}
.note-card .np-rows>div{padding-block:6px;display:flex;gap:14px;align-items:baseline}
.note-card :is(.np-rows,.np-tasks)>div+div,.note-card .np-sum{border-top:1px solid var(--rule)}
.note-card :is(.np-pair,.np-rows) strong{font-size:13px;font-weight:570;color:var(--ink);max-width:42%;flex:none}
.note-card .np-memo{white-space:pre-line}
.note-card .np-album{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,140px),1fr));border-radius:13px;overflow:hidden;gap:4px}
.note-card .np-album>*{display:block;position:relative;min-height:100px;max-height:235px;aspect-ratio:1.41;width:100%;background:#eee}
.note-card .np-album img{display:block;position:absolute;inset:0;width:100%;height:100%;object-fit:cover;border-radius:0;max-height:none}
.note-card .np-album span{position:absolute;inset:auto 0 0;color:#fff;font-size:12px;font-weight:600;line-height:1.5;padding:25px 10px 9px;background:linear-gradient(transparent,#000b)}
.note-card .np-credit{margin:0;padding:0;border:0}
.note-card .np-credit summary{cursor:pointer;margin:0;padding:0;font:inherit;color:inherit}
.note-card .np-credit a{color:inherit}
.note-card .np-credit div{margin-block:3px}
.note-card .np-part{min-width:0;margin-block:5px}
.note-card .np-section{margin-bottom:6px;font-weight:570;color:var(--ink)}
.note-card :where(.np-trail,.np-quotations,.np-paragraphs)>div>div>span,.note-card :where(.np-quotations,.np-paragraphs)>div>span{display:block}
.note-card .np-quotations{border-inline-start:3px solid var(--ink);padding-inline-start:14px;font-size:16px}
.note-card .np-scroll{overflow-x:auto;max-width:100%;border:1px solid var(--rule);border-radius:10px;margin:0}
.note-card .np-scroll table{border-collapse:collapse;width:100%;margin:0;border:0;line-height:1.6;font-size:14px;table-layout:auto;min-width:0}
.note-card .np-scroll :is(td,th){min-width:92px;padding:9px 12px;border:0;border-block-end:1px solid var(--rule);background:transparent;text-align:start;color:inherit;font-size:inherit;font-weight:400;white-space:pre-wrap}
.note-card .np-scroll th{font-weight:560}.note-card .np-scroll thead th{color:var(--ink);background:var(--rule)}
.note-card .np-scroll tbody tr:last-child>*{border:0}
.note-card .np-part .np-pair strong{max-width:none}
.note-card .np-part .np-pair b{font-size:inherit;line-height:1.38;font-weight:520}
.note-card [data-part=numbers] .np-pair b{font-size:1.45em;font-weight:640}
.note-card .np-part :is(.np-pair,.np-flights)>div{background:#ffffffaa;border:1px solid var(--rule);padding:12px 15px;border-radius:12px}
.note-card .np-flights>div+div,.note-card .np-paragraphs>div+div{margin-top:7px}
.note-card .np-air{color:var(--ink);font-size:13px;padding-bottom:6px}
@container(max-width:470px){
 .note-card .np-album:has(>:nth-child(3):last-child){grid-template-columns:1fr 1fr}
 .note-card .np-album:has(>:nth-child(3):last-child)>:first-child{grid-column:1/-1;max-height:190px}
 .note-card .np-trail{column-gap:7px}
 .note-card .np-sample{flex-wrap:wrap;gap:6px}
}
@media print{.note-card[data-template]{print-color-adjust:exact;-webkit-print-color-adjust:exact}.note-card .np-credit>div{display:block}}
`;
