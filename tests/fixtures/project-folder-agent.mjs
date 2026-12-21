// A local-only peer copied into a unique temporary profile by the native project tests.
// Only the synthetic protocol turn may write, and only below that temporary root.
import {randomUUID} from 'node:crypto';
import {writeFileSync, realpathSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import path from 'node:path';
import readline from 'node:readline';

const root = path.dirname(fileURLToPath(import.meta.url));
const send = value => process.stdout.write(JSON.stringify({jsonrpc:'2.0',...value})+'\n');
let id, cwd;
readline.createInterface({input:process.stdin}).on('line',line=>{
  const message = JSON.parse(line);
  const p = message.params ?? {};
  const reply = result => send({id:message.id,result});
  if (message.method==='initialize') reply({userAgent:'project-folder-test'});
  else if (message.method==='account/read') reply({account:{type:'chatgpt',accountId:'local-fixture'}});
  else if (message.method==='model/list') reply({data:[]});
  else if (message.method==='config/read') reply({config:{}});
  else if (message.method==='configRequirements/read') reply({requirements:null});
  else if (message.method==='thread/start' || message.method==='thread/resume') {
    id=p.threadId||randomUUID();
    cwd=p.cwd;
    reply({thread:{id,cwd},model:'local-test'});
  } else if (message.method==='turn/start') {
    reply({turn:{id:'test-turn'}});
    const prompt=p.input[0].text;
    if (path.basename(root).startsWith('qd-native-recall-')) {
      // Retain presence flags only. Never persist a model request or its content.
      const seen={
        route:prompt.includes('其余只选类型'),linked:prompt.includes('当前项目记忆'),
        one:prompt.includes('入口要留出三米过道'),two:prompt.includes('出口需要一条无障碍通道'),
        follow:prompt.includes('这次还要留意'),fresh:prompt.includes('开馆前还应检查'),
        latest:prompt.includes('馆长有空了'),private:prompt.includes('私用水壶'),prior:prompt.includes('灯架已经就位'),
        tentative:prompt.includes('未确认建议'),timeline:prompt.includes('日程时间'),
      };
      writeFileSync(path.join(root,'observations.jsonl'),JSON.stringify(seen)+'\n',{flag:'a'});
      const text=JSON.stringify(seen.route?{route:'note',draft:false,reuse:false}:
        {answer:seen.linked?'本轮核对结束':'优先留出人员通行空间。'});
      send({method:'item/completed',params:{threadId:id,item:{type:'agentMessage',id:'result',text}}});
      send({method:'turn/completed',params:{threadId:id,turn:{id:'test-turn',status:'completed'}}});
      return;
    }
    const name=prompt.match(/请生成 HTML 汇报（([一二三四五六])）/u)?.[1];
    const inside=path.basename(root).startsWith('qd-native-folder-') && cwd===process.cwd() &&
      (!p.cwd||p.cwd===cwd) && realpathSync(cwd).startsWith(root+path.sep) && !cwd.includes('Downloads');
    const valid=inside && !!name && prompt.includes('禁止在系统下载目录');
    if (valid) {
      writeFileSync('汇报'+name+'.html','<h1>项目汇报</h1>',{flag:'wx'});
      send({method:'item/completed',params:{threadId:id,item:{type:'agentMessage',id:'result',text:'已保存汇报'+name}}});
    }
    send({method:'turn/completed',params:{threadId:id,turn:{id:'test-turn',status:valid?'completed':'failed'}}});
  } else if (message.id!==undefined) reply({});
});
