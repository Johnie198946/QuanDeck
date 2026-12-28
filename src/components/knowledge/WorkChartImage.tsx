import {chartNames,chartSvg,type WorkChart} from '../../data/workChart';

export function WorkChartImage({cells,spec,title}:{cells:string[][];spec:WorkChart;title:string}){
 const svg=chartSvg(cells,spec,title);
 if(!svg)return null;
 return <img className="workChartPlot" draggable={false} data-chart={spec.kind}
   alt={[title,chartNames[spec.kind],...cells.slice(1).map(([label,value])=>label+' '+value+spec.unit)].join('，')}
   src={'data:image/svg+xml;charset=utf-8,'+encodeURIComponent(svg)}/>;
}
