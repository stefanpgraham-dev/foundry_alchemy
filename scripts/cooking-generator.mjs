// Pure Cooking effect table. Built dynamically from GM-owned Buff Items.
export const MEAL_TIERS=['common','rare','exotic'];
export const RARITY_SCORE={common:0,rare:1,exotic:2};
export const REAGENT_PRICE={common:15,rare:125,exotic:400};
export const RECIPE_PORTIONS={common:1,rare:2,exotic:5};
export const MAX_EFFECTS={common:2,rare:3,exotic:6}; // The six-clause Oriathen Plain Feast is a valid exceptional reference.
export const normalizeText=text=>String(text||'').trim().replace(/\s+/g,' ');
export function reagentPrice(cost){
 return Object.entries(cost||{}).reduce((sum,[key,quantity])=>{
  if(!/^(common|rare|exotic)_(curative|poisonous|reactive)$/.test(key)||!Number.isSafeInteger(Number(quantity))||Number(quantity)<1)throw Error('Invalid reagent requirement '+key);
  return sum+Number(quantity)*REAGENT_PRICE[key.split('_')[0]];
 },0);
}
export function buffType(name){
 const t=String(name).toLowerCase();
 if(/maximum.*hp|current hp/.test(t))return 'maximum-hp';
 if(/temporary hp/.test(t))return 'temp-hp';
 if(/regain.*hp/.test(t))return 'healing';
 if(/tremorsense|darkvision|magic.*presence|magical aura/.test(t))return 'senses';
 if(/swimming|speed|difficult terrain|breathe underwater|hold breath/.test(t))return 'movement';
 if(/damage on|damage boost|damage.*hit/.test(t))return 'offence';
 if(/saving throw|saves|poisoned|frightened|charmed|resistance/.test(t))return 'defence';
 if(/ability checks|perception checks|athletics checks|survival checks|initiative/.test(t))return 'skills';
 return 'utility';
}
export function normalizeBuff(source){
 const flags=source?.flags?.['alchemy-workbench']?.cookingBuff||source;
 const id=flags?.id||source?.id;
 if(!id||!flags?.name&&!source?.name)return null;
 return {id:String(id),name:normalizeText(flags.name||source.name),description:String(flags.description||source.system?.description?.value||''),
  rarities:Array.isArray(flags.rarities)?flags.rarities:MEAL_TIERS,
  affinities:Array.isArray(flags.affinities)?flags.affinities:[],
  weight:Math.max(0,Number(flags.weight??1)),
  minReagentTier:flags.minReagentTier||'common',
  power:Math.max(0,Number(flags.power??1)),
  type:flags.type||buffType(flags.name||source.name),
  incompatible:Array.isArray(flags.incompatible)?flags.incompatible:[],
  sampleIds:Array.isArray(flags.sampleIds)?flags.sampleIds:[]};
}
function fits(buff,tier,cost){
 if(!buff.rarities.includes(tier)||buff.weight<=0)return false;
 if(tier!=='exotic'&&(/immun(?:ity|e) to (?:frightened|poisoned|charmed)/i.test(buff.name)))return false;
 const properties=new Set(Object.keys(cost).map(k=>k.split('_')[1]));
 if(properties.size===0)return buff.power===0&&/temporary hp/i.test(buff.name);
 const highest=Math.max(...Object.keys(cost).map(k=>RARITY_SCORE[k.split('_')[0]]??0));
 if(highest<(RARITY_SCORE[buff.minReagentTier]??0))return false;
 return !buff.affinities.length||buff.affinities.some(a=>properties.has(a));
}
export function eligibleBuffs(buffItems,tier,cost){
 if(!MEAL_TIERS.includes(tier))throw Error('Invalid meal tier.');
 return buffItems.map(normalizeBuff).filter(Boolean).filter(b=>fits(b,tier,cost));
}
export function conflictKey(buff){
 const name=String(buff.name||'').toLowerCase();
 if(/temporary hp/.test(name))return 'temporary-hp';
 if(/maximum.*hp|current hp/.test(name))return 'maximum-hp';
 if(/regain.*hp/.test(name))return 'healing';
 if(/darkvision/.test(name))return 'darkvision';
 if(/tremorsense/.test(name))return 'tremorsense';
 if(/damage.*hit/.test(name))return 'offence';
 return '';
}
export function compatibleBuffs(buffA,buffB){
 return !(buffA.incompatible?.includes(buffB.id)||buffB.incompatible?.includes(buffA.id))&&
   !(conflictKey(buffA)&&conflictKey(buffA)===conflictKey(buffB));
}
export function sampleLegal(recipe,buffs){
 const clauses=recipe.effects.split(';').map(normalizeText).filter(Boolean);
 const eligible=eligibleBuffs(buffs,recipe.tier,recipe.cost);
 const matched=clauses.map(t=>eligible.find(b=>b.name===t&&b.sampleIds.includes(recipe.id))||eligible.find(b=>b.name===t));
 const budget=reagentPrice(recipe.cost)/15;
 const power=matched.reduce((s,b)=>s+(b?.power||0),0);
 const compatible=matched.every((b,i)=>b&&matched.slice(0,i).every(other=>compatibleBuffs(b,other)));
 return {legal:matched.every(Boolean)&&compatible&&power<=budget+1e-8&&clauses.length<=MAX_EFFECTS[recipe.tier],
  missing:clauses.filter((_,i)=>!matched[i]),power,budget,count:clauses.length};
}
export function rollBuffs(buffItems,tier,cost,random=Math.random){
 const pool=eligibleBuffs(buffItems,tier,cost);
 let budget=reagentPrice(cost)/15;
 const selected=[],max=MAX_EFFECTS[tier],desired=Object.keys(cost).length===0?1:1+Math.floor(random()*max);
 for(let attempt=0;attempt<desired;attempt++){
  const choices=pool.filter(b=>b.power<=budget+1e-8&&!selected.some(s=>s.id===b.id||s.name===b.name)
    &&selected.every(s=>compatibleBuffs(s,b))
    );
  if(!choices.length)break;
  const total=choices.reduce((s,x)=>s+x.weight,0);
  let roll=random()*total;
  const chosen=choices.find(b=>(roll-=b.weight)<0)||choices.at(-1);
  selected.push(chosen);budget-=chosen.power;
 }
 if(!selected.length)throw Error('No legal buffs for the selected materials. Change the reagent mix.');
 if(tier==='common'&&Object.keys(cost).length===0&&(!selected.every(b=>/temporary hp/i.test(b.name))||selected.length>1))
  throw Error('Food-only meals must grant at most one temporary HP.');
 return {buffs:selected,cost:{...cost},reagentValue:reagentPrice(cost),
  effects:selected.map(b=>b.name).join('; '),remainingPower:budget};
}
// One reagent unit in the recipe buys one roll in its category and rarity.
export function validateExperimentalCost(tier,cost){
 if(!MEAL_TIERS.includes(tier))throw Error('Invalid meal tier.');
 reagentPrice(cost);
 const categories=new Set();let count=0;
 for(const [key,q] of Object.entries(cost)){
  const category=key.split('_')[1];
  if(categories.has(category))throw Error('Choose only one reagent rarity per '+category+' category.');
  categories.add(category);count+=Number(q);
 }
 if(count>MAX_EFFECTS[tier])throw Error('This meal supports at most '+MAX_EFFECTS[tier]+' reagent rolls per recipe.');
 if(!count&&tier!=='common')throw Error('Rare and Exotic meals require prepared reagents.');
 return count;
}
export function experimentalPool(buffItems,tier,key){
 const [rarity,category]=key.split('_');
 return buffItems.map(normalizeBuff).filter(Boolean).filter(b=>b.weight>0&&b.rarities.includes(tier)&&b.affinities.includes(category)
  &&(RARITY_SCORE[b.minReagentTier]??0)<=RARITY_SCORE[rarity]
  &&b.power<=REAGENT_PRICE[rarity]/15+1e-8
  &&(tier==='exotic'||!/immun(?:ity|e) to (?:frightened|poisoned|charmed)/i.test(b.name)));
}
export function rollExperimentalBuffs(buffItems,tier,cost,random=Math.random){
 const count=validateExperimentalCost(tier,cost);
 if(!count)return rollBuffs(buffItems,tier,cost,random);
 const selected=[];
 // Most restrictive tables first to improve compatible completion.
 const slots=Object.entries(cost).flatMap(([key,q])=>Array.from({length:q},()=>({key,pool:experimentalPool(buffItems,tier,key)}))).sort((a,b)=>a.pool.length-b.pool.length);
 // Search compatible assignments with weighted random ordering; never silently
 // charge reagents for a roll which cannot produce a compatible effect.
 let attempts=0;
 function choose(index){
  if(index===slots.length)return true;
  if(++attempts>50000)return false;
  const choices=slots[index].pool.filter(b=>!selected.some(s=>s.id===b.id||s.name===b.name)&&selected.every(s=>compatibleBuffs(s,b)));
  while(choices.length){
   let roll=random()*choices.reduce((n,b)=>n+b.weight,0);
   const i=choices.findIndex(b=>(roll-=b.weight)<0),chosen=choices.splice(i<0?choices.length-1:i,1)[0];
   selected.push(chosen);if(choose(index+1))return true;selected.pop();
  }
  return false;
 }
 if(!choose(0))throw Error('Not enough compatible meal effects for this reagent mix. Reduce quantities or change reagent category.');
 return {buffs:selected,cost:{...cost},reagentValue:reagentPrice(cost),effects:selected.map(b=>b.name).join('; '),remainingPower:reagentPrice(cost)/15-selected.reduce((n,b)=>n+b.power,0)};
}
export function validateBuffCatalog(recipes,buffs){
 return recipes.map(recipe=>({id:recipe.id,name:recipe.name,...sampleLegal(recipe,buffs)})).filter(r=>!r.legal);
}
