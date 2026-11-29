import {getDocument,GlobalWorkerOptions} from 'pdfjs-dist';
import workerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';

export async function readPdfPages(bytes:ArrayBuffer) {
  GlobalWorkerOptions.workerSrc=workerUrl;
  const assets=new URL(import.meta.env.BASE_URL+'pdfjs/',window.location.href).href;
  const task=getDocument({data:new Uint8Array(bytes),cMapUrl:assets+'cmaps/',cMapPacked:true,standardFontDataUrl:assets+'standard_fonts/',wasmUrl:assets+'wasm/'});
  try{
    const document=await task.promise;
    const pages:string[]=[];
    let chars=0;
    for(let index=1;index<=document.numPages;index++){
      const page=await document.getPage(index);
      const content=await page.getTextContent();
      const text=content.items.map(item=>'str' in item?item.str+(item.hasEOL?'\n':' '):'').join('').trim();
      pages.push(text);
      chars+=text.length;
      if(chars>500000)throw Error('PDF 文字超过识别容量，请分章节导入。');
      page.cleanup();
    }
    if(!pages.some(Boolean))throw Error('PDF 没有文字层，请导入可识别文字的版本。');
    return pages;
  }finally{await task.destroy();}
}
