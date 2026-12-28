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
    if (path.basename(root).startsWith('qd-native-intake-')) {
      const seen={
        route:prompt.includes('其余只选类型'),travel:prompt.includes('和用户一起梳理旅行想法'),
        work:prompt.includes('协作完成当前工作笔记'),article:prompt.includes('这是应用内可编辑的整篇初稿'),
        research:prompt.includes('日本旅游市场研究报告'),outline:prompt.includes('本轮只拟研究提纲'),
        revised:prompt.includes('按作者批注逐项修改')&&prompt.includes('按季节分组'),
        approved:prompt.includes('作者已确认的研究提纲')&&prompt.includes('按季节分组'),
        direct:prompt.includes('请用一句话解释沉没成本'),first:prompt.includes('下周又要讲北岸'),
        prior:prompt.includes('这次给谁讲'),reply:prompt.includes('面向业务团队'),
        private:prompt.includes('帆布测试资料'),local:prompt.includes('仅本机，今天有哪些任务'),
      };
      writeFileSync(path.join(root,'observations.jsonl'),JSON.stringify(seen)+'\n',{flag:'a'});
      const outline={answer:seen.revised?'已调整样本分组。':'请核对统计口径。',outline:{
        title:'旅游市场比较方法',focus:'不同市场怎样比较？',sections:[
          {title:'比较口径',point:'统一统计对象',evidence:'统计说明'},
          {title:seen.revised?'按季节分组':'样本分组',point:'比较各组趋势',evidence:'分组样本',visual:'折线图'}]}};
      const draft=seen.research?{answer:'先核对样本口径，再比较各地需求。',title:'旅游市场比较方法',blocks:[
        {type:'p',text:'先确认各地统计周期和覆盖人群。'},{type:'h',title:'比较口径',level:2},{type:'p',text:'区分住宿人次和入境人数。'},
        {type:'h',title:'按季节分组'},{type:'p',text:'使用相同季节的有效样本。'},
        {type:'chart',title:'合成样本数',unit:'份',kind:'line',cells:[['季节','样本'],['春',10],['夏',20]],source:'测试资料',caption:'统计有效样本。'},
        {type:'illustration',title:'行旅示意',paths:[['M0 0H640V360H0Z','#bedce2'],['M0 360L340 40L640 360Z','#6c9688'],['M20 360L470 113L640 360Z','#174571']]}]}:
        {answer:'先介绍交付情况，再确认风险。',title:'进展和风险',blocks:[
        {type:'p',text:'工作已进入核对阶段。'},{type:'h',title:'风险清单',level:2},{type:'p',text:'下一步需要确认材料。'}]};
      const text=seen.route?JSON.stringify(seen.first&&!seen.reply?{ask:'这次给谁讲？',quandeck_lookup:'北岸'}:
          {route:seen.reply?'briefing':'note',draft:false,reuse:false}):
        seen.travel?'这次最想体验什么？':seen.direct?'沉没成本是已经付出且无法收回的成本。':
        JSON.stringify(seen.outline?outline:seen.article?draft:{answer:'先面向听众讲清楚交付范围。'});
      send({method:'item/completed',params:{threadId:id,item:{type:'agentMessage',id:'result',text}}});
      send({method:'turn/completed',params:{threadId:id,turn:{id:'test-turn',status:'completed'}}});
      return;
    }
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
