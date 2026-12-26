import {Children,cloneElement,isValidElement,type ReactNode} from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import {safeDiscussionUrl} from '../../src/data/discussion';
import {answerEmphasis} from '../../src/components/knowledge/answerEmphasis';
import '../../src/components/knowledge/note-answer.css';

type ProseNode={type:string;value?:string;children?:ProseNode[];data?:{hName:string}};

// Only parsed prose may become an action. Leave code, links and unknown
// source numbers alone, and never turn an agent-supplied URL into a command.
function sourceNumbers(){
  return (root:ProseNode)=>{
    function visit(node:ProseNode){
      if(!node.children||node.type==='link'||node.type==='linkReference')return;
      node.children=node.children.flatMap(child=>{
        if(child.type!=='text'||!child.value?.includes('[S')){visit(child);return [child];}
        return child.value.split(/(\[S\d+\])/u).filter(Boolean).map(value=>{
          const text={type:'text',value};
          return /^\[S\d+\]$/u.test(value)?{type:'citation',data:{hName:'sup'},children:[text]}:text;
        });
      });
    }
    visit(root);
  };
}

export function AgentAnswerMarkdown({text,className='',citation,action}:{
  text:string;className?:string;citation?:(id:string)=>ReactNode;action?:(line:number)=>ReactNode;
}) {
  return <div className={'qd-answer-reading '+className}>
    <div className="qd-answer-content">
      <ReactMarkdown skipHtml remarkPlugins={citation?[remarkGfm,answerEmphasis,sourceNumbers]:[remarkGfm,answerEmphasis]} urlTransform={url=>safeDiscussionUrl(url)??''}
        components={{
          ...(action&&{
            li:({node,children,...props})=><li {...props}>{children}{action(node?.position?.start.line??0)}</li>,
            tr:({node,children,...props})=>{
              const button=action(node?.position?.start.line??0);
              if(!button)return <tr {...props}>{children}</tr>;
              const cells=Children.toArray(children);
              let last=cells.length-1;
              while(last>=0&&!isValidElement(cells[last]))last--;
              return <tr {...props}>{cells.map((cell,i)=>i===last&&isValidElement<{children:ReactNode}>(cell)
                ?cloneElement(cell,{},cell.props.children,button):cell)}</tr>;
            },
          }),
          sup:({children})=>citation&&typeof children==='string'?(citation(children.slice(1,-1))??children):<sup>{children}</sup>,
          a:({href,children})=>href?<a href={href} target="_blank" rel="noreferrer">{children}</a>:<span>{children}</span>,
          img:({alt})=><span>{alt}</span>,
          table:({children})=><div className="qd-answer-table"><table>{children}</table></div>,
        }}>{text}</ReactMarkdown>
    </div>
  </div>;
}
