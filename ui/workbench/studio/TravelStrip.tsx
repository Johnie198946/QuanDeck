import {Icon} from '../../../src/components/ui/Icon';
import {checkedService} from '../../../src/data/studioBudget';
import {tripChecks} from '../../../src/data/studioConnections';
import {travelConnections} from '../../../src/data/maps/studioRoute';
import {useStudio} from './context';

export function TravelStrip(){
  const {plan,result,go,chooseLeg,tab,selectDay}=useStudio();
  if(!plan)return null;
  const {legs}=travelConnections(plan.days,0);
  const motor=legs.filter(l=>l.item.journey?.mode!=='walk');
  const checks=tripChecks(plan,result),check=checks[0];
  const rail=motor.filter(v=>checkedService(v.item,v.day,plan,result)?.selected);
  const options=motor.filter(v=>{
    const c=checkedService(v.item,v.day,plan,result);
    return c?.options.length&&!c.selected;
  });
  const estimates=motor.filter(v=>v.item.journey!.basis==='plan'&&!rail.includes(v)).length;
  if(!motor.length&&!check)return null;
  return <div className="qds-transit-summary">
    {!!motor.length&&<button type="button" onClick={()=>go('traffic')}>
      <Icon name="transit" size={18}/><span><b>交通衔接</b><small>{motor.length} 段{rail.length?' · 已对照 '+rail.length+' 段时刻表':''}</small></span>
      {checks.length>0?<em>{checks.length} 处提醒</em>:estimates>0&&<em>{estimates} 段按预计时段</em>}<Icon name="chevron-right" size={14}/>
    </button>}
    {tab==='body'&&check&&<button type="button" data-status="check" onClick={()=>{
        if(check.day&&check.id)chooseLeg(check.id,check.day-1);
        else {selectDay(Math.max(0,check.day-1));go(check.day?'traffic':'sources');}
      }}>
      <Icon name="alert" size={15}/><span>{check.day?'第 '+check.day+' 天 · ':''}{check.why}</span><b>去核对</b><Icon name="chevron-right" size={13}/>
    </button>}
    {tab==='body'&&options.length>0&&<button type="button" data-status="choice" onClick={()=>chooseLeg(options[0].item.id,options[0].day)}>
      <Icon name="ride-rail" size={15}/><span>有 {options.length} 段建议时间可对照铁路班次</span><b>对照班次</b><Icon name="chevron-right" size={13}/>
    </button>}
  </div>;
}
