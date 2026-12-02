import { useEffect, useRef, useState, type RefObject } from 'react';
import { itineraryNode } from './ReadingItineraryInline';
import { InlinePlaceAction } from './InlinePlaceAction';
import { ReadingPlacePicker } from './ReadingPlacePicker';
import { itineraryUrl, linkedPlace, parseItinerary, type ReadingItinerary, type SavedItinerary } from './readingPlace';
import './reading-itinerary.css';

type PlaceRequest = { range: Range; previous?:Range; backward: boolean; group?: HTMLElement; route?: ReadingItinerary & {id?:string}; stopIndex?:number; focus?: HTMLElement };
type Options = { content: RefObject<HTMLDivElement|null>; lastRange: RefObject<Range|undefined>; disabled: boolean;
  components:(range:Range,source:HTMLElement)=>void; restore: (range: Range) => void; save: () => void; commit?: () => Promise<unknown> };

export function usePlaceWriter({content,lastRange,disabled,restore,save,commit,components}: Options) {
  const [request, setRequest] = useState<PlaceRequest>();
  const [error, setError] = useState('');
  const confirmed = useRef<{href: string; route: SavedItinerary} | undefined>(undefined);
  function open(group?: HTMLElement, floatingRange?:Range, stopIndex?:number) {
    const editor = content.current;
    if (!editor || disabled) return;
    const selection = window.getSelection();
    const active = selection?.rangeCount ? selection.getRangeAt(0) : undefined;
    const prior = active && editor.contains(active.commonAncestorContainer) ? active : lastRange.current;
    if(floatingRange && !editor.contains(floatingRange.startContainer))return;
    const current = floatingRange ?? prior;
    let range: Range;
    if (current && editor.contains(current.commonAncestorContainer)) range = current.cloneRange();
    else { range = document.createRange(); range.selectNodeContents(editor); range.collapse(false); }
    const imported = group instanceof HTMLAnchorElement ? linkedPlace(group.href,group.textContent?.trim()) : undefined;
    const route = group && (parseItinerary(group.dataset.readingItinerary ?? '') ??
      (imported ? {stops:[imported],roadTrip:false} : undefined));
    if (group && !route) return;
    confirmed.current = undefined;
    setError('');
    setRequest({range,group,route,stopIndex,previous:prior?.cloneRange(),backward: !!prior && selection?.anchorNode === prior.endContainer && selection.anchorOffset === prior.endOffset,
      focus:document.activeElement instanceof HTMLElement ? document.activeElement : undefined});
  }

  function confirm(value: ReadingItinerary) {
    const href = itineraryUrl(value, request?.route?.id ?? crypto.randomUUID());
    const route = parseItinerary(href);
    if (!route) throw Error('地点信息无法保存，请重新选择。');
    confirmed.current = {href,route};
  }

  function close() {
    const saved = request, result = confirmed.current, editor = content.current;
    confirmed.current = undefined; setRequest(undefined);
    if (!saved || !editor) return;
    // A native dialog makes the editor inert until it unmounts.
    requestAnimationFrame(() => {
      if (!editor.isConnected) return;
      if (!result) {
        // A subsequent click or tab takes precedence over restoring dialog focus.
        const focused=document.activeElement;
        if(focused && focused!==document.body && focused!==editor && focused!==saved.focus)return;
        const previous=saved.previous ?? saved.range;
        if (!saved.group && editor.contains(previous.commonAncestorContainer)) {
          restore(previous);
          if (saved.backward) window.getSelection()?.setBaseAndExtent(previous.endContainer,previous.endOffset,previous.startContainer,previous.startOffset);
        } else if (saved.focus?.isConnected) saved.focus.focus({preventScroll:true});
        return;
      }
      let range: Range;
      if (saved.group && editor.contains(saved.group)) {
        range = document.createRange(); range.selectNode(saved.group);
      } else if (!saved.group && editor.contains(saved.range.commonAncestorContainer)) {
        range = saved.range.cloneRange(); range.collapse(false);
        const container = range.endContainer;
        const element = container instanceof Element ? container : container.parentElement;
        const boundary = element?.closest('pre') ?? element?.closest('a,code,[contenteditable=false]');
        if (boundary && editor.contains(boundary)) range.setStartAfter(boundary);
        range.collapse(true);
      } else {setError('原插入位置已变化，请重新选择。');return;}
      restore(range);
      const node = itineraryNode(result.href,result.route);
      const insertion = crypto.randomUUID();
      node.dataset.placeInsertion = insertion;
      // Chromium can report false after inserting HTML at an unfocused hover
      // position. Its unique DOM marker confirms this exact undoable insertion.
      document.execCommand('insertHTML',false,node.outerHTML);
      const inserted = editor.querySelector<HTMLElement>('[data-place-insertion="'+insertion+'"]');
      if (!inserted) { setError('地址未插入，请重试。'); return; }
      delete inserted.dataset.placeInsertion;
      const after = document.createRange(); after.setStartAfter(inserted); after.collapse(true); restore(after);
      lastRange.current=after.cloneRange();
      save();
      void commit?.().catch(cause=>setError(cause instanceof Error ? cause.message : '笔记暂时无法保存，草稿已保留。'));
    });
  }
  useEffect(() => {
    const editor = content.current;
    if (!editor || disabled) return;
    const edit = (event: MouseEvent) => {
      if (!(event.target instanceof Element) || event.ctrlKey||event.metaKey||event.altKey||event.shiftKey) return;
      const station=event.target.closest<HTMLElement>('[data-reading-stop]');
      const group=station?.closest<HTMLElement>('[data-reading-itinerary]');
      const legacy=event.target.closest<HTMLAnchorElement>('a[href]');
      if(group && station){
        event.preventDefault();
        open(group,undefined,Number(station.dataset.readingStop));
      } else if(legacy && linkedPlace(legacy.href,legacy.textContent?.trim()) && !getSelection()?.toString()){
        event.preventDefault();
        open(legacy,undefined,0);
      }
    };
    editor.addEventListener('click',edit);
    return () => editor.removeEventListener('click',edit);
  });
  return {
    open: () => open(),
    button: <InlinePlaceAction components={components} content={content} disabled={disabled || !!request} insert={range=>open(undefined,range)}/>,
    dialog: <>{error && <p className="qr-place-error" role="alert">{error}</p>}{request &&
      <ReadingPlacePicker value={request.route} initialStop={request.stopIndex} onConfirm={confirm} onClose={close}/>}</>,
  };
}
