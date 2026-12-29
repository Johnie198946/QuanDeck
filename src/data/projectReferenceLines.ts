import type {ProjectReference} from './projectChatRecords';

export type LocatedValue={text:string;index:number};
const number=/(?<![\w.])(?:[¥￥$€£]\s*)?\d{1,7}(?:,\d{3})*(?:\.\d+)?(?:\s?(?:%|元|美元|GB|TB|MB|kg|公斤|小时))?(?!\w|\.\d)/giu;
const valueKey=(text:string)=>text.replace(/^[¥￥$€£]\s*/u,'').replace(/(?:美元|元)$/u,'').trim().toLowerCase();
const precise=(text:string)=>/[¥￥$€£.%]|元|GB|MB|TB|kg|公斤|小时/iu.test(text)||text.length>=4;
function uniqueValue(rows:ProjectReference[],text:string){
  const key=valueKey(text);
  const hits:number[]=[];
  rows.forEach((row,i)=>{
    for(const match of row.excerpt.matchAll(number)){
      const unit=/[¥￥$€£]|美元|元/u.exec(match[0])?.[0];
      const currency=(s:string)=>s==='元'||s==='￥'?'¥':s==='美元'?'$':s;
      const expected=/[¥￥$€£]|美元|元/u.exec(text)?.[0];
      if(unit&&expected&&currency(unit)!==currency(expected))continue;
      if(valueKey(match[0])===key)hits.push(i);
    }
  });
  return hits.length===1?hits[0]:undefined;
}

// Numeric anchors are navigational matches, never an assertion that a
// figure has been verified. An ambiguous value has no automatic link.
export function locatedValues(text:string,refs:ProjectReference[]){
  const result:LocatedValue[]=[];
  const visited=new Set<string>();
  for(const match of text.matchAll(number)){
    if(visited.size>=80||result.length>=12)break;
    const value=match[0];
    if(visited.has(value)||!precise(value))continue;
    visited.add(value);
    const index=uniqueValue(refs,value);
    if(index!==undefined)result.push({text:value,index});
  }
  return result;
}

export function narrowReferences(answer:string,references?:ProjectReference[]){
  if(!references?.length)return;
  const candidates:ProjectReference[]=[];
  for(const ref of references){
    let offset=0;
    for(const line of ref.excerpt.split('\n')){
      const fragment=line.trim();
      if(fragment.length>1&&candidates.length<120)candidates.push({...ref,excerpt:fragment,offset:ref.offset+offset+line.indexOf(fragment),
        clipped:ref.clipped||fragment!==ref.excerpt});
      offset+=line.length+1;
    }
  }
  const matches=locatedValues(answer,candidates);
  if(!matches.length)return references;
  const positions=new Set(matches.map(match=>match.index));
  const linked=candidates.filter((_,i)=>positions.has(i));
  // Keep the other evidence classes available, without duplicating a
  // matched excerpt as a second, full-length source.
  return [...linked,...references.filter(row=>!linked.some(line=>line.key===row.key))].slice(0,12);
}

// Only focus a changed value if the surrounding text identifies exactly
// one line. For rewrites, missing or ambiguous lines, keep the source visible.
export function matchedLineChange(excerpt:string,current:string){
  if(excerpt.includes('\n')||excerpt.length>2400)return;
  const results:Array<{before:string;value:string;after:string}>=[];
  const values=[...excerpt.matchAll(number)];
  if(!values.length||values.length>24)return;
  const candidates=current.split('\n').map(line=>line.trim()).filter(line=>line.length<=3000);
  for(const match of values){
    const before=excerpt.slice(0,match.index),after=excerpt.slice(match.index+match[0].length);
    if((before+after).trim().length<2)continue;
    for(const line of candidates){
      if(!line.startsWith(before)||!line.endsWith(after))continue;
      const value=line.slice(before.length,line.length-after.length);
      if(value!==match[0]&&[...value.matchAll(number)][0]?.[0]===value)results.push({before,value,after});
      if(results.length>1)return;
    }
  }
  return results[0];
}

type Node={type?:string;value?:string;tagName?:string;properties?:Record<string,unknown>;children?:Node[]};
export function linkReferenceValues(links:LocatedValue[]){
  return function plugin(){
    return (tree:Node)=>{
      const lookup=new Map(links.map(row=>[row.text,row.index]));
      function visit(node:Node) {
        if(!node.children||['a','code','pre','button','mark','svg'].includes(node.tagName??''))return;
        node.children=node.children.flatMap((child):Node[]=>{
          if(child.type!=='text'||!child.value){visit(child);return [child];}
          const pieces:Node[]=[];
          let offset=0;
          for(const m of child.value.matchAll(number)){
            const index=lookup.get(m[0]);
            if(index===undefined)continue;
            if(m.index>offset)pieces.push({type:'text',value:child.value.slice(offset,m.index)});
            pieces.push({type:'element',tagName:'mark',properties:{'data-source-index':index},children:[{type:'text',value:m[0]}]});
            offset=m.index+m[0].length;
          }
          if(!pieces.length)return [child];
          if(offset<child.value.length)pieces.push({type:'text',value:child.value.slice(offset)});
          return pieces;
        });
      }
      visit(tree);
    };
  };
}
