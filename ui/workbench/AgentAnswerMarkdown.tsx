import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import {safeDiscussionUrl} from '../../src/data/discussion';
import {answerEmphasis} from '../../src/components/knowledge/answerEmphasis';
import '../../src/components/knowledge/note-answer.css';

export function AgentAnswerMarkdown({text,className=''}:{text:string;className?:string}) {
  return <div className={'qd-answer-reading '+className}>
    <div className="qd-answer-content">
      <ReactMarkdown skipHtml remarkPlugins={[remarkGfm,answerEmphasis]} urlTransform={url=>safeDiscussionUrl(url)??''}
        components={{
          a:({href,children})=>href?<a href={href} target="_blank" rel="noreferrer">{children}</a>:<span>{children}</span>,
          img:({alt})=><span>{alt}</span>,
          table:({children})=><div className="qd-answer-table"><table>{children}</table></div>,
        }}>{text}</ReactMarkdown>
    </div>
  </div>;
}
