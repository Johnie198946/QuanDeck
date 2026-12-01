import {Icon,type IconName} from '../ui/Icon';

const filled:Partial<Record<IconName,string>>={
  home:'M2.8 10.6 12 3l9.2 7.6-1.3 1.6-1.3-1.1V20h-4.2v-5.8H9.6V20H5.4v-8.9l-1.3 1.1z',
  pencil:'m3.6 15.8 9.8-9.9 4.7 4.7-9.9 9.8H3.6zm11.2-11.3 1.2-1.2a2 2 0 0 1 2.8 0l1.9 1.9a2 2 0 0 1 0 2.8l-1.2 1.2z',
  bulb:'M8.5 19h7v1.2a1 1 0 0 1-1 1h-5a1 1 0 0 1-1-1zM12 2.8a7.1 7.1 0 0 1 4.9 12.3c-.7.7-1.1 1.4-1.3 2.2H8.4c-.2-.8-.6-1.5-1.3-2.2A7.1 7.1 0 0 1 12 2.8z',
  'check-square':'M6.6 3.5h10.8a3.1 3.1 0 0 1 3.1 3.1v10.8a3.1 3.1 0 0 1-3.1 3.1H6.6a3.1 3.1 0 0 1-3.1-3.1V6.6a3.1 3.1 0 0 1 3.1-3.1zm3.8 12.4 6-6-1.4-1.4-4.6 4.6-1.8-1.8-1.4 1.4z',
  clock:'M12 3a9 9 0 1 1 0 18 9 9 0 0 1 0-18zm-1 4.4v5.1l4 2.8 1.1-1.6-3.1-2.2V7.4z',
  search:'M10.5 3a7.5 7.5 0 1 0 4.2 13.7l4.4 4.4 2-2-4.4-4.4A7.5 7.5 0 0 0 10.5 3zm0 3a4.5 4.5 0 1 1 0 9 4.5 4.5 0 0 1 0-9z',
};

export function NavigationGlyph({name,current}:{name:IconName;current:boolean}){
  const solid=filled[name];
  if(!current || !solid)return <Icon name={name} size={19}/>;
  return <svg viewBox="0 0 24 24" width={19} height={19} aria-hidden="true" fill="currentColor"><path fillRule="evenodd" d={solid}/></svg>;
}
