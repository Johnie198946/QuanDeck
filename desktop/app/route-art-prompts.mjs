// This is the production prompt contract. No region-specific prompt branches.
export const atlasArtVersion = 'geographic-gouache/3';
export const atlasStyle = 'A continuous, geographically faithful oblique aerial travel illustration, like a finely painted relief map. Matte gouache and translucent watercolor on warm ivory paper. Diffuse daylight from upper left, subtle soft shadows, natural terrain colors with luminous turquoise water, soft sage vegetation, fine stone-grey streets. Local architecture, geography and season determine the subject. No symbols, labels, lettering, route lines, legend, compass, UI, panorama borders or printed words.';

export const atlasTemplates = {
  landscape: `{{style}}
Restyle the supplied geographic guide in its given orientation in place. Preserve shorelines, islands, rivers, harbours, ridges, roads and settlement extents at precisely the same positions. The camera stays overhead with subtle relief. This single continuous landscape must read like the actual location, with no isolated cards or icon grid. Do not invent stops or attractions. Keep space for separately composited authentic landmark miniatures and accessible vector labels.
Frame: {{frame}}
Settlements and natural features recorded in the guide: {{geography}}
Independent place names and normalized anchors: {{stops}}
Travel modes in order: {{modes}}
Season: {{season}}`,
  landmark: `{{style}}
A single destination miniature on a transparent background, grounded at bottom centre. Use an elevated three-quarter view, realistic construction and characteristic silhouette. Reproduce the verified features below. If the description is insufficient, depict the actual geographic setting at modest scale; do not invent a famous monument. No labels, plinth, frames, halos, icons or cards. Keep a tight clean silhouette for compositing on the landscape.
Place and region: {{place}}
Kind: {{kind}}
Referenced local features: {{features}}
Season: {{season}}`,
};
export function atlasPrompt(kind, input) {
  const template=atlasTemplates[kind];
  if (!template) throw Error('不支持的路线插画类型');
  const values={...input,style:atlasStyle};
  return template.replace(/\{\{(\w+)\}\}/g,(_,name)=>{
    const value=values[name];
    if(value===undefined) throw Error('缺少生图参数 '+name);
    return JSON.stringify(value).slice(0,9000);
  });
}
