// A local-only peer copied into a unique temporary profile by project-folders.native.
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
