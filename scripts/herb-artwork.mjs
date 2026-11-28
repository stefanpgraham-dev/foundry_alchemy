/** Local herb art selection. Never changes a custom World Item picture by default.
 * Compendium entries are intentionally read-only; update imported World Items. */
const PREFIX='modules/alchemy-workbench/assets/herbs/';
export const herbImageName=name=>String(name||'').normalize('NFKD').toLowerCase()
 .replace(/[\u0300-\u036f]/g,'').replace(/[^a-z0-9]/g,'');
export const bundledHerbImage=entry=>typeof entry?.img==='string' &&
 entry.img.startsWith(PREFIX) && /\.(?:png|jpe?g|webp)$/i.test(entry.img)?entry.img:'';
export const isDefaultHerbImage=path=>{
 const p=String(path||'').trim();
 return !p||/^icons\/svg\//i.test(p)||
  /^systems\/dnd5e\/icons\/svg\//i.test(p)||
  /^modules\/alchemy-workbench\/assets\/herbs\/[^/]+\.svg$/i.test(p);
};
/** Returns one decision per matching World Item. Case/punctuation-insensitive
 * matching is anchored to exact registry names, not a partial substring. */
export function herbArtworkPlan(worldItems=[],registry={herbs:[]},{overwriteCustom=false}={}){
 const byName=new Map((registry.herbs||[]).map(h=>[herbImageName(h.name),h]));
 const result={updates:[],unchanged:[],custom:[],unbundled:[],unmatched:[]};
 for(const item of worldItems){
  if(!item||!item.id||!item.name||item.documentName!=='Item')continue;
  const h=byName.get(herbImageName(item.name));
  if(!h){result.unmatched.push(item);continue;}
  const target=bundledHerbImage(h);
  if(!target){result.unbundled.push(item);continue;}
  if(String(item.img||'')===target){result.unchanged.push(item);continue;}
  if(!overwriteCustom&&!isDefaultHerbImage(item.img)){result.custom.push(item);continue;}
  result.updates.push({item,from:String(item.img||''),to:target});
 }
 return result;
}
