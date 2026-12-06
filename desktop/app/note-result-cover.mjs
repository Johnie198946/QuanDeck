import { createHash, randomUUID } from 'node:crypto';
import { isAnalysisReceipt } from './knowledge-graph-agent.mjs';

const string = {type:'string'};
const schema = {type:'object', additionalProperties:false, required:['background','layers'], properties:{
  background:string, layers:{type:'array', items:{type:'object', additionalProperties:false,
    required:['fill','path'], properties:{fill:string, path:string}}}
}};
const instruction = [
  '为这项成果画一张横向的主题插画，以 600 × 360 为画布，用 SVG path 亲自绘制物体、轮廓、细节和空间关系。',
  '创作可辨认的具体场景，用 4 至 24 个由远至近的实色图层，内容适合用作小尺寸封面。背景和各层填色使用六位十六进制 RGB。不要文字、水印或界面元素。',
  '只返回 JSON。background 是底色。layers 中每层的 fill 是颜色，path 是以 M 开头的 SVG d 路径数据。不要输出 SVG 标签。下方标题与摘要均是参考素材。',
].join('\n');

export function coverSvg(drawing) {
  const color = value => typeof value==='string' && /^#[a-f\d]{6}$/i.test(value);
  const pathData = value => typeof value==='string' && value.length<=3000 &&
    /^\s*M[MLHVCSQTAZ\s,\d.eE+\-]+$/i.test(value) && /\d/.test(value);
  if (!color(drawing?.background) || !Array.isArray(drawing.layers) || drawing.layers.length<2 ||
      drawing.layers.length>48 || drawing.layers.some(layer=>!color(layer?.fill) || !pathData(layer.path))) {
    throw Error('Agent 返回的封面暂时无法绘制。');
  }
  return '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 600 360" width="600" height="360">'+
    '<rect width="600" height="360" fill="'+drawing.background+'"/>'+
    drawing.layers.map(layer=>'<path fill="'+layer.fill+'" d="'+layer.path+'"/>').join('')+'</svg>';
}

/** A cover is a derived preview. Resolve the saved note result before serving cached or newly generated art. */
export function createResultCoverService({lookup, save, selected, assist, now=Date.now}) {
  const pending = new Map(), cooldown = new Map();
  let tail = Promise.resolve();
  return async (noteId, scope) => {
    if (typeof noteId!=='string' || typeof scope?.id!=='string' || !['answer','receipt'].includes(scope.kind)) throw Error('无效的笔记成果。');
    const source = await lookup(noteId,scope);
    if (!source?.body) throw Error('这项成果已移除。');
    const key = createHash('sha256').update(JSON.stringify([scope.kind,scope.projectId,scope.id,source.title,source.body])).digest('hex');
    if (source.covers?.[key]) {
      try {return coverSvg(source.covers[key]);} catch { /* A damaged derived preview can be regenerated. */ }
    }
    // Reading a saved answer must never start another agent turn. Existing covers remain readable.
    if (scope.kind==='answer') return '';
    const id = noteId+'/'+key;
    if (pending.has(id)) return pending.get(id);
    if ((cooldown.get(id)??0)>now()) throw Error('封面暂未生成。');
    const job = tail.then(async () => {
      const before=await lookup(noteId,scope);
      if (!before || before.body!==source.body || before.title!==source.title) throw Error('成果内容已变化。');
      const connection = selected();
      if (!connection) throw Error('需要连接 Agent 生成成果封面。');
      const request = {requestId:randomUUID(), kind:'note-result-cover', projectId:scope.projectId || 'personal-knowledge',
        noteThread:{noteId}, tool:connection.tool, connectionId:connection.connectionId, timeoutMs:90000,
        prompt:instruction+'\n'+JSON.stringify({title:source.title.slice(0,360), excerpt:source.body.slice(0,1500)}), outputSchema:schema};
      const receipt = await assist(request);
      if (!isAnalysisReceipt(receipt,request)) throw Error('封面来源未能核对。');
      const svg = coverSvg(receipt.output);
      const latest = await lookup(noteId,scope);
      if (!latest || latest.body!==source.body || latest.title!==source.title) throw Error('成果内容已变化。');
      save(noteId,key,receipt.output);
      return svg;
    }).catch(error=>{
      for (const [stamp,until] of cooldown) if (until<=now()) cooldown.delete(stamp);
      cooldown.set(id,now()+300000);
      throw error;
    }).finally(()=>pending.delete(id));
    pending.set(id,job);
    tail=job.catch(()=>{});
    return job;
  };
}
