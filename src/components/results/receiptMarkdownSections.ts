import {LiveInk} from '../ui/ai/LiveInk';
import {rehypeStreamWords} from '../ui/ai/streamWords';
import { createContext, useContext } from 'react';
import {receiptRouteFigures} from './receiptRouteFigures';
import { rehypeReplyPhotos } from './rehypeReplyPhotos';

export const InlineReceiptPreview=createContext(false);
export const ReceiptFlightLookup=createContext<((blockId:string)=>import('../../data/receiptFlightResults').ReceiptFlightResults|undefined) | undefined>(undefined);
export const ReceiptNote = createContext<import('../../data/knowledgeNotes').KnowledgeNote | undefined>(undefined);
export const SuppressReceiptRouteFigures=createContext(false);
export const CaptureReceiptSections = createContext(false);

interface Block {
  tagName?: string;
  position?: {start:{offset?:number};end:{offset?:number}};
  properties?: Record<string,unknown>;
  children?: Block[];
}

// Use the parser's positions in the displayed Markdown. Duplicate titles, links and image
// captions can otherwise match another section of the same reply.
function markReceiptSections() {
  return (tree:Block,file:{value:unknown})=>{
    const markdown=file.value;
    if(typeof markdown!=='string') return;
    const visit=(parent:Block)=>{
      const blocks=parent.children??[];
      for(const [index,block] of blocks.entries()) {
        const level=Number(/^h([1-6])$/.exec(block.tagName??'')?.[1]);
        const start=block.position?.start.offset;
        if(level && start!==undefined) {
          const boundary=blocks.slice(index+1).find(sibling=>{
            const next=Number(/^h([1-6])$/.exec(sibling.tagName??'')?.[1]);
            return next && next<=level;
          });
          const end=boundary?.position?.start.offset??parent.position?.end.offset??markdown.length;
          block.properties={...block.properties,'data-receipt-section':markdown.slice(start,end).trim()};
        }
        if(block.children)visit(block);
      }
    };
    visit(tree);
  };
}

const clipPlugins=[rehypeReplyPhotos, markReceiptSections];
const photoPlugins=[rehypeReplyPhotos];
const noteClipPlugins=[...clipPlugins,receiptRouteFigures];
const notePhotoPlugins=[...photoPlugins,receiptRouteFigures];
export function useReplyMarkdownPlugins(photos:boolean) {
  const capture=useContext(CaptureReceiptSections), note=useContext(ReceiptNote);
  const suppress=useContext(SuppressReceiptRouteFigures);
  const live=useContext(LiveInk);
  const plugins=note && !suppress && (photos || capture) ? (capture ? noteClipPlugins : notePhotoPlugins)
    : capture ? clipPlugins : photos ? photoPlugins : [];
  return live ? [...plugins,rehypeStreamWords] : plugins;
}
