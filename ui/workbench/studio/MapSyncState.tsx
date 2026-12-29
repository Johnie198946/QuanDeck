import {useCallback,useEffect,useRef,useState} from 'react';
import {desktopHost} from '../../../src/integration/desktop';
import type {MapSyncStatus} from '../../../src/integration/online';
import {ModalDialog,DialogCloseButton} from '../../../src/components/ui/ModalDialog';
import {Icon} from '../../../src/components/ui/Icon';
import './map-import.css';

const details={
  done:'路线、个人修改和照片已加密保存到账号，可在「我的资料」中查看。',
  signin:'已存在本机。请到「我的设置 → 数据管理 → 在线服务与加密同步」登录，再回来同步。',
  account:'这批资料属于原账号。请使用保存时的账号登录，再继续同步。',
  claim:'这些内容是在未登录时保存的。确认后，将本次旅行中待同步的资料加密存入当前账号。',
  waiting:'正在加密并上传。收到服务器确认后才会标为已同步。',
  retry:'网络暂不可用，稍后会自动重试。本机内容已保留。',
  stale:'本机记录已变化。请打开原卡片检查后重新保存。',
  key:'首次同步需要另存恢复密钥。换设备时请使用原来的恢复密钥。',
  conflict:'云端版本已变化。为避免覆盖，请先在「我的资料」核对版本。',
  capacity:'文件过大或容量不足，请在「我的资料」检查可用空间。',
  attachment:'有照片缺失或无法验证，请在原卡片中重新添加。',
  refused:'服务器未接收这份资料。已保留本机版本。',
};
const shared={
  accepted:'公开地点已加入共享库。',duplicate:'共享库中已有此地点，已去重。',waiting:'正在核对公开地点。',
  retry:'共享库暂时无法连接，稍后会自动重试。',conflict:'地点编号或坐标有冲突，未写入共享库。',
  capacity:'共享库容量不足，地点暂未收录。',refused:'地点未通过公开资料检查，未写入共享库。',
};

export function MapSyncState({id}:{id:string}){
  const host=desktopHost();
  const [info,update]=useState<MapSyncStatus>(),[open,show]=useState(false),[error,warn]=useState(false);
  const last=useRef(0);
  const read=useCallback(async(action:'status'|'claim'|'retry'='status')=>{
    const seq=++last.current;
    try{
      const result=await desktopHost()?.tripMapSync?.(id,action);
      if(last.current===seq){update(result);warn(false)}
    }catch{if(last.current===seq)warn(true)}
  },[id]);
  useEffect(()=>{
    if(!host?.tripMapSync)return;
    const unsubscribe=host.onTripMapSync?.(()=>void read());
    void read();
    return ()=>{last.current++;unsubscribe?.()};
  },[read,host]);
  if(!info&&!error)return <span className="qds-state"><Icon name="check" size={13}/>已存本机</span>;
  const state=info?.state;
  const waiting=state==='waiting'||info?.shared==='waiting';
  const publicProblem=info?.shared&&!['duplicate','accepted','waiting'].includes(info.shared);
  const label=error?'同步状态未知':waiting?'地图同步中':state==='done'&&!publicProblem?'地图已同步':
    state==='signin'?'本机已存 · 待登录':state==='key'?'待启用同步':state==='claim'?'待确认同步':'地图待同步';
  return <>
    <button type="button" className="qds-state qds-sync" aria-label={'地图同步详情 · '+label}
      title="查看地图同步详情" onClick={()=>{show(true);void read()}}>
      <Icon name={waiting?'refresh':state==='done'&&!publicProblem?'check':'lock'} size={14}/>{label}
    </button>
    {open&&<ModalDialog className="qds-sync-detail" aria-label="地图同步详情" onDismiss={()=>show(false)}>
      <header><strong>地图同步</strong><DialogCloseButton label="关闭同步详情" onClick={()=>show(false)}/></header>
      <div role="status">
        {error?<p>暂时无法读取同步状态。</p>:info&&<>
          <h3>账号私有{info.pending?' · '+info.pending+' 项待同步':''}</h3>
          <p>{details[info.state]}</p>
          <h3>共享地点库</h3>
          <p>{info.shared?shared[info.shared]:'没有已核实的公开地点需要上传。'}仅共享地图提供的地点编号、名称、类别和坐标。</p>
        </>}
      </div>
      {error||state==='key'||state==='claim'||state==='retry'||state==='capacity'||info?.shared==='retry'?
        <button type="button" className="qr-primary-action" onClick={()=>void read(state==='claim'?'claim':'retry')}>
          {state==='key'?'启用加密同步':state==='claim'?'同步到当前账号':'重试'}
        </button>:null}
    </ModalDialog>}
  </>;
}
