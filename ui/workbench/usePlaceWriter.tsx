import { useRef, useState, type RefObject } from 'react';
import { itineraryNode } from './ReadingItineraryInline';
import { InlinePlaceAction } from './InlinePlaceAction';
import { ReadingPlacePicker } from './ReadingPlacePicker';
import { useReadingDetail } from './ReadingDetailContext';
import { itineraryUrl, parseItinerary, type ReadingItinerary, type SavedItinerary } from '../../src/data/maps/readingPlace';
import './reading-itinerary.css';

type PlaceRequest = { range: Range; previous?:Range; backward: boolean; focus?: HTMLElement };
type Options = { content: RefObject<HTMLDivElement|null>; lastRange: RefObject<Range|undefined>; disabled: boolean;
  components:(range:Range,source:HTMLElement)=>void; restore: (range: Range) => void; save: () => void; commit?: () => Promise<unknown> };

export function usePlaceWriter({content,lastRange,disabled,restore,save,commit,components}: Options) {
  const reading = useReadingDetail();
  const [request, setRequest] = useState<PlaceRequest>();
  const [error, setError] = useState('');
  const confirmed = useRef<{href: string; route: SavedItinerary} | undefined>(undefined);
  function open(floatingRange?:Range) {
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
    confirmed.current = undefined;
    setError('');
    setRequest({range,previous:prior?.cloneRange(),backward: !!prior && selection?.anchorNode === prior.endContainer && selection.anchorOffset === prior.endOffset,
      focus:document.activeElement instanceof HTMLElement ? document.activeElement : undefined});
  }

  function confirm(value: ReadingItinerary) {
    const href = itineraryUrl(value, crypto.randomUUID());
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
        if (editor.contains(previous.commonAncestorContainer)) {
          restore(previous);
          if (saved.backward) window.getSelection()?.setBaseAndExtent(previous.endContainer,previous.endOffset,previous.startContainer,previous.startOffset);
        } else if (saved.focus?.isConnected) saved.focus.focus({preventScroll:true});
        return;
      }
      let range: Range;
      if (editor.contains(saved.range.commonAncestorContainer)) {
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
      reading?.open({kind:'place',presentation:'map',place:result.route.stops[0],itinerary:result.route,stopIndex:0}, inserted.querySelector('button') ?? inserted);
      void commit?.().catch(cause=>setError(cause instanceof Error ? cause.message : '笔记暂时无法保存，草稿已保留。'));
    });
  }
  return {
    open: () => open(),
    button: <InlinePlaceAction components={components} content={content} disabled={disabled || !!request} insert={open}/>,
    dialog: <>{error && <p className="qr-place-error" role="alert">{error}</p>}{request &&
      <ReadingPlacePicker onConfirm={confirm} onClose={close}/>}</>,
  };
}
