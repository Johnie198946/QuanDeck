import logo from '../../assets/obsidian-logo-gradient.svg';

// Original icon from https://obsidian.md/brand. Keep the intrinsic proportions and colours.
export function ObsidianLogo({size=18}:{size?:number}){
  return <img src={logo} alt="" aria-hidden="true" width={size} height={size} draggable={false}
    style={{width:size,height:size,flexShrink:0,objectFit:'contain'}}/>;
}
