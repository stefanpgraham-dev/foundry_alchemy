import {refreshCatalogue,refreshSummary} from './catalogue-refresh.mjs';
// World-facing Cooking Item sources and population utilities.
const MID='alchemy-workbench';
export const MEAL_ICON='icons/consumables/food/bowl-stew-brown.webp';
export const MEAL_ICONS=Object.freeze(Object.fromEntries(['common','rare','exotic'].map(t=>[t,'modules/'+MID+'/assets/cooking/'+t+'.svg'])));
export const mealIcon=tier=>MEAL_ICONS[tier]||MEAL_ICONS.common;
export const isBundledMeal=r=>Boolean(r?.id&&!r.generated&&!r.id.startsWith('cook-custom-')&&(r.id.startsWith('cook-')||r.id.startsWith('standard-')));
export const mealGroup=r=>!isBundledMeal(r)?'Custom':r.id.startsWith('standard-')?'General':'Wraeclast';
export const MEAL_DURATION={common:3600,rare:28800,exotic:86400};
export const MEAL_EAT_TIME={common:60,rare:600,exotic:3600};
export const durationLabel=s=>s>=3600?(s/3600)+' hour'+(s===3600?'':'s'):(s/60)+' minute'+(s===60?'':'s');
export const retiredCulinaryId=id=>id==='cook-raw-glowcap';
const legacyIcons=new Set(['icons/consumables/food/herbs-bundle-brown.webp','icons/skills/trades/cooking-pot-meal-orange.webp','icons/svg/item-bag.svg','icons/svg/mystery-man.svg','icons/svg/unknown.svg']);
export const needsCookingIcon=img=>!img||legacyIcons.has(img);
const iconCache=new Map();
async function iconExists(path){
 if(!iconCache.has(path))iconCache.set(path,(async()=>{try{const r=await fetch(path,{method:'HEAD'});return r.ok&&(!r.headers?.get('content-type')||r.headers.get('content-type').startsWith('image/'));}catch{return false;}})());
 return iconCache.get(path);
}
export async function ingredientIcon(name){
 const n=String(name).toLowerCase(),folder='icons/consumables/food/';
 const candidates=/honey|nectar|syrup|resin|brine|sauce|oil|vinegar|distillate|extract|tonic|essence|bitters|garum|culture|wort/.test(n)?['jar-honey-yellow.webp','bottle-oil-yellow.webp','bowl-liquid-brown.webp']:
 /fungus|cap|truffle|spore|mycelium|mushroom/.test(n)?['mushroom-brown.webp','mushrooms-brown.webp','mushroom-red.webp']:
 /fig|berry|date|lime|olive|fruit/.test(n)?['berries-red.webp','fruit-apple-red.webp','apple-red.webp']:
 /grain|barley|malt|yeast/.test(n)?['bread-loaf-brown.webp']:
 /pepper|spice|saffron|cumin/.test(n)?['pepper-red.webp','spice-bag-brown.webp']:['herbs-green.webp','vegetable-carrot-orange.webp','bread-loaf-brown.webp'];
 for(const name of candidates)if(await iconExists(folder+name))return folder+name;
 return MEAL_ICON;
}
// Explicit effect durations can be shorter than the whole meal.
export function effectDuration(text,tier){
 const clause=String(text);
 // A breath-holding limit or the duration of a once-per-meal activated ability
 // is not the expiry of the ability to use that benefit.
 if(/^(?:once\b|hold breath\b)/i.test(clause.trim()))return MEAL_DURATION[tier];
 const cap=clause.match(/\bfor (\d+) (minutes?|hours?)(?: after finishing)?\b/i);
 return cap?Math.min(MEAL_DURATION[tier],Number(cap[1])*(cap[2].toLowerCase().startsWith('hour')?3600:60)):MEAL_DURATION[tier];
}
const stripMealDuration=(s,tier)=>String(s).replace(/ for (\d+) hours?\b(?! after finishing)/gi,(m,n)=>Number(n)*3600===MEAL_DURATION[tier]?'':m).replace(/\s*\(rebalanced draft\)/gi,'');
export function mealEffectDuration(effect,tier){
 const cap=Number(effect?.flags?.[MID]?.cookingDurationCap??effect?.getFlag?.(MID,'cookingDurationCap'));
 return cap>0?Math.min(cap,MEAL_DURATION[tier]):MEAL_DURATION[tier];
}
export function mealTimingDescription(recipe,{mundane=false}={}){
 const parts=String(recipe.effects||'').split(';').map(x=>x.trim()).filter(Boolean).map(x=>stripMealDuration(x,recipe.tier));
 const instant=parts.filter(x=>/^regain\b.*\bHP\b/i.test(x));
 const ongoing=parts.filter(x=>!instant.includes(x));
 return (mundane?'<p><strong>Effects:</strong> None (ordinary food).</p>':
  (ongoing.length?'<p><strong>Effects:</strong> '+esc(ongoing.join('; '))+'</p><p><strong>Effect duration:</strong> '+durationLabel(MEAL_DURATION[recipe.tier])+'.</p>':'')+
  (instant.length?'<p><strong>Instantaneous on consumption:</strong> '+esc(instant.join('; '))+'.</p>':''))+
  '<p><strong>Eating time:</strong> '+durationLabel(MEAL_EAT_TIME[recipe.tier])+'.</p>';
}
const esc=s=>foundry.utils.escapeHTML(String(s??''));
export const SOURCE_KEYS=['foodSources','mealFolderId','buffFolderId'];
export const cookingConfig=()=>game.settings.get(MID,'cookingConfig')||{};
export const cookingRecipes=()=>game.settings.get(MID,'cookingRecipes')||[];
export async function documentFromUuid(uuid){
 if(!uuid||typeof uuid!=='string')return null;
 try{const item=await fromUuid(uuid);return item?.documentName==='Item'?item:null;}catch{return null;}
}
export function worldItemFromUuid(uuid){return /^Item\.[^.]+$/.test(uuid||'')?game.items?.get(uuid.slice(5)):null;}
const visibilityCache=new Map();
export async function prepareCookingVisibility(user=game.user){
 const remote=cookingRecipes().filter(x=>x.outputUuid&&!x.outputUuid.startsWith('Item.'));
 await Promise.all(remote.map(async r=>{
  const doc=await documentFromUuid(r.outputUuid);
  visibilityCache.set(user.id+':'+r.outputUuid,Boolean(doc&&(user.isGM||doc.testUserPermission?.(user,'OBSERVER'))));
 }));
}
export function visibleRecipe(recipe,user=game.user){
 const item=worldItemFromUuid(recipe.outputUuid);
 return item?Boolean(user?.isGM||item.testUserPermission?.(user,'OBSERVER')):Boolean(visibilityCache.get(user?.id+':'+recipe.outputUuid));
}
export function foodSourceOptions(){
 const cfg=cookingConfig();
 return Array.isArray(cfg.foodSources)?cfg.foodSources:[];
}
export async function addFoodSource(uuid,units=1){
 if(!game.user?.isGM)throw Error('Only a GM may map base foods.');
 const item=await documentFromUuid(uuid);
 if(!item)throw Error('Drop a World Item or compendium Item.');
 const n=Number(units);if(!Number.isFinite(n)||n<=0||n>100)throw Error('Food units must be between 0 and 100.');
 const cfg=cookingConfig(),old=foodSourceOptions().filter(x=>x.uuid!==item.uuid);
 await game.settings.set(MID,'cookingConfig',{...cfg,foodSources:[...old,{uuid:item.uuid,name:item.name,img:item.img,units:n}]});
}
export async function changeFoodSource(uuid,units){
 if(!game.user?.isGM)throw Error('Only GM may change food mappings.');
 const cfg=cookingConfig(),next=foodSourceOptions().map(x=>x.uuid===uuid?{...x,units:Number(units)}:x);
 if(!Number.isFinite(Number(units))||Number(units)<=0||Number(units)>100)throw Error('Food units must be positive.');
 await game.settings.set(MID,'cookingConfig',{...cfg,foodSources:next});
}
export async function removeFoodSource(uuid){
 if(!game.user?.isGM)throw Error('GM only.');
 const cfg=cookingConfig();
 await game.settings.set(MID,'cookingConfig',{...cfg,foodSources:foodSourceOptions().filter(x=>x.uuid!==uuid)});
}
const folders=()=>game.folders?.contents?.filter(f=>f.type==='Item')||[];
export async function ensureFolder(field,name){
 const cfg=cookingConfig(),id=cfg[field];
 if(id&&game.folders?.get(id))return id;
 const folder=await Folder.create({name,type:'Item'});
 await game.settings.set(MID,'cookingConfig',{...cfg,[field]:folder.id});
 return folder.id;
}
export async function setFolder(field,id){
 if(!game.user?.isGM||!['mealFolderId','buffFolderId'].includes(field))throw Error('GM-only Cooking folder.');
 if(id&&(!game.folders?.get(id)||game.folders.get(id).type!=='Item'))throw Error('Select an Item folder.');
 await game.settings.set(MID,'cookingConfig',{...cookingConfig(),[field]:id});
}
export function folderItems(field){
 const id=cookingConfig()[field];
 return id?game.items?.contents?.filter(x=>x.folder?.id===id)||[]:[];
}
const readData=async path=>{
 const response=await fetch('modules/'+MID+'/data/'+path);
 if(!response.ok)throw Error('Missing Cooking seed data: '+path);
 return response.json();
};
export function recipeFromItem(item){
 const flags=item?.getFlag?.(MID,'cookingRecipe')||item?.flags?.[MID]?.cookingRecipe;
 return flags?{...flags,outputUuid:item.uuid,name:item.name}:null;
}
export async function populateBuffs(){
 if(!game.user?.isGM)throw Error('GM only.');
 const folder=await ensureFolder('buffFolderId','Cooking Buffs');
 const {buffs}=await readData('cooking-buffs.json');
 const current=new Set(folderItems('buffFolderId').map(i=>i.getFlag?.(MID,'cookingBuff')?.id).filter(Boolean));
 const docs=buffs.filter(b=>!current.has(b.id)).map(b=>({name:b.name,type:'feat',folder,img:'icons/magic/life/heart-hand-gold-green.webp',
  system:{description:{value:'<p>'+esc(b.description)+'</p>'}},flags:{[MID]:{cookingBuff:b}}}));
 if(docs.length)await Item.createDocuments(docs);
 return docs.length;
}
export const DEFAULT_RECIPES=[
 {id:'standard-bread-and-broth',name:'Bread and Broth',tier:'common',portions:1,cost:{},effects:'+1 temporary HP for 1 hour'},
 {id:'standard-herbed-stew',name:'Herbed Stew',tier:'common',portions:1,cost:{common_curative:1},effects:'+3 temporary HP; +1 on Wisdom ability checks'},
 {id:'standard-roast-game',name:'Roast Game (General)',tier:'rare',portions:2,cost:{common_curative:2,common_reactive:1},effects:'+8 temporary HP; +1 on Wisdom ability checks'},
 {id:'standard-fishermans-supper',name:"Fisherman's Supper",tier:'rare',portions:2,cost:{common_reactive:3,common_curative:1},effects:'+8 temporary HP; Swimming Speed equal to walking Speed; +1 on Strength (Athletics) checks while swimming'},
 {id:'standard-festival-feast',name:'Festival Feast',tier:'exotic',portions:5,cost:{rare_curative:2,common_reactive:8},effects:'Maximum/current HP +10; resistance to Poison damage; +2 on Wisdom ability checks'},
 {id:'standard-woodland-banquet',name:'Woodland Banquet',tier:'exotic',portions:5,cost:{rare_reactive:2,common_curative:8},effects:'Maximum/current HP +10; resistance to Poison damage; +2 on Wisdom (Survival) and Dexterity (Stealth) checks; ignore nonmagical plant-based difficult terrain'}
];

export const mealRarity=tier=>tier==='exotic'?'veryRare':tier==='rare'?'rare':'common';
const CULTURAL_FLAVOUR={
 'Imperial Azmeri':'An Imperial Azmeri speciality, shaped by cultivated grain, rich sauces and the traditions of formal dining.',
 'Azmeri Remnant':'A woodland Azmeri dish, prepared with foraged produce and the traditions of forest camps.',
 'Ezomyte':'An Ezomyte highland favourite, meant for cold evenings and the shared tables of clan households.',
 'Kalguur':'A Kalguur dish reflecting coastal harvests, herbs and carefully recorded kitchen traditions.',
 'Karui':'A Karui preparation rooted in coastal gathering, root vegetables and earth-oven cooking.',
 'Maraketh':'A Maraketh dish adapted to desert travel, fragrant spices and the hospitality of caravan camps.',
 'Oriathen':'An Oriathen meal in the tradition of restraint, favouring simple ingredients and deliberate preparation.',
 'Stygian':'A Stygian underground speciality, made using cultivated fungi and the patient art of fermentation.',
 'Wraeclast':'A Wraeclast survivor’s meal, assembled from whatever the land and hard travel can provide.'
};
export function mealFlavor(recipe){
 const culture=recipe.culture||'General';
 const prefix=CULTURAL_FLAVOUR[culture]||'A hearty dish prepared for everyday travellers and adventurers.';
 return recipe.flavor||recipe.description||prefix;
}
export function mealDescription(recipe){
 return '<p>'+esc(mealFlavor(recipe))+'</p>'+
  '<p><strong>Origin:</strong> '+esc(recipe.culture||'General')+'</p>'+
  mealTimingDescription(recipe);
}
export async function populateMeals(){return refreshMealCatalogue(false);}
export async function linkMealOutput(recipeId,uuid){
 if(!game.user?.isGM)throw Error('Only a GM may map output Items.');
 const doc=await documentFromUuid(uuid);
 if(!doc)throw Error('Drop a World Item or compendium Item.');
 const recipes=cookingRecipes(),recipe=recipes.find(r=>r.id===recipeId);
 if(!recipe)throw Error('Recipe is not in the catalogue.');
 if(isBundledMeal(recipe))throw Error('Duplicate the bundled recipe as Custom before changing its output.');
 await game.settings.set(MID,'cookingRecipes',recipes.map(r=>r.id===recipeId?{...r,outputUuid:doc.uuid}:r));
}
export function discoveredRecipeOwnership(user){
 return user&&!user.isGM?{default:0,[user.id]:2}:undefined;
}
export async function saveWorldMealRecipe(recipe,sourceUuid='',discoverer=null){
 if(!game.user?.isGM)throw Error('Only a GM may save custom recipes.');
 const folder=(await ensureMealFolders()).Custom;
 const doc=sourceUuid?await documentFromUuid(sourceUuid):null;
 const chosen=new Set(recipe.buffIds||[]);
 const sourceBuffs=folderItems('buffFolderId').filter(b=>chosen.has(b.getFlag?.(MID,'cookingBuff')?.id));
 const effects=recipeEffects(recipe,doc);
 const ownership=discoveredRecipeOwnership(discoverer);
 const item=await Item.create({name:recipe.name,type:'consumable',folder,img:mealIcon(recipe.tier),effects,...(ownership?{ownership}:{}),
  system:{quantity:1,rarity:mealRarity(recipe.tier),description:{value:mealDescription(recipe)}},
  flags:{[MID]:{cookingRecipe:recipe}}});
 try{await game.settings.set(MID,'cookingRecipes',[...cookingRecipes(),{...recipe,outputUuid:item.uuid}]);}
 catch(error){try{await item.delete();}catch(rollback){console.error('Cooking recipe cleanup failed',rollback);}throw error;}
 return item;
}

// Culinary raw material Items are imported into the EXISTING Alchemy raw-material
// directory and prepared through the normal Reagent Preparation workflow.
export const STANDARD_CULINARY_MATERIALS=[
 ['Restorative Herb Extract','common_curative'],
 ['Spiced Pepper Concentrate','common_poisonous'],
 ['Fermentation Starter','common_reactive'],
 ['Refined Medicinal Honey','rare_curative'],
 ['Aged Bitter Spice','rare_poisonous'],
 ['Alchemical Yeast Culture','rare_reactive']
].map(([name,key])=>({id:'cook-default-'+name.toLowerCase().replace(/[^a-z0-9]+/g,'-'),
 name,cultures:['General'],reagents:[key],rarity:key.split('_')[0],
 value:{common:15,rare:125,exotic:400}[key.split('_')[0]],
 description:'A specially prepared culinary raw material. Refine into '+key.replace('_',' ')+' reagent before use in Cooking.'}));
export const INGREDIENT_ICONS=Object.freeze(Object.fromEntries(['common','rare','exotic'].map(t=>[t,'modules/'+MID+'/assets/cooking/ingredient-'+t+'.svg'])));
export const culinaryIcon=tier=>INGREDIENT_ICONS[tier==='veryRare'?'exotic':tier]||INGREDIENT_ICONS.common;
export const INGREDIENT_CULTURES=Object.freeze({
 'Azmeri — Imperial':'Imperial Azmeri','Azmeri Remnant — Woodland':'Azmeri Remnant','Ezomyte — Celtic / Scottish':'Ezomyte',
 'Kalguur — Greek':'Kalguur','Karui — Oceanic':'Karui','Maraketh — Desert':'Maraketh','Oriathen — Temperance':'Oriathen',
 'Stygian — Subterranean':'Stygian','Wraeclast — Survival':'Wraeclast',General:'General'
});
export function ingredientGroup(raw){
 const cultures=[...new Set((raw.cultures||[]).map(c=>INGREDIENT_CULTURES[c]||c))];
 return cultures.length>1?'Shared':cultures[0]||'General';
}
const ingredientSeedId=item=>item.getFlag?.(MID,'culinaryIngredientId')||item.flags?.[MID]?.culinaryIngredientId;
const isBundledIngredient=id=>typeof id==='string'&&(id.startsWith('cook-raw-')||id.startsWith('cook-default-'));
const parentFolderId=f=>f.folder?.id||f.parent?.id||f._source?.folder||(typeof f.folder==='string'?f.folder:null);
export function descendantFolderIds(root,all){
 const ids=new Set([root]);let changed=true;
 while(changed){changed=false;for(const f of all)if(f.type==='Item'&&ids.has(parentFolderId(f))&&!ids.has(f.id)){ids.add(f.id);changed=true;}}
 return [...ids];
}
export async function ensureIngredientFolders(){
 if(!game.user?.isGM)throw Error('GM only.');
 const cfg=game.settings.get(MID,'directoryConfig')||{},cook=cookingConfig();
 const other=[cfg.herbFolderId,cfg.creatureFolderId,cfg.reagentFolderId,cfg.potionFolderId,cook.mealFolderId,cook.buffFolderId].filter(Boolean);
 let root=game.folders.get(cfg.cookingFolderId);
 if(cfg.cookingFolderId&&!root)throw Error('Configured Cooking Ingredients folder no longer exists. Select a dedicated folder.');
 if(!root)root=folders().find(f=>f.name==='Alchemy Cooking Raw Materials'&&!other.includes(f.id));
 if(root){
  if(root.type!=='Item'||other.some(id=>descendantFolderIds(root.id,folders()).includes(id)||descendantFolderIds(id,folders()).includes(root.id)))throw Error('Use a dedicated Cooking Ingredients root outside other source folders.');
 }else root=await Folder.create({name:'Alchemy Cooking Raw Materials',type:'Item'});
 const ids={root:root.id};
 for(const name of [...new Set([...Object.values(INGREDIENT_CULTURES),'Shared','Custom'])]){
  const existing=folders().find(f=>f.name===name&&parentFolderId(f)===root.id);
  ids[name]=(existing||await Folder.create({name,type:'Item',folder:root.id})).id;
 }
 return ids;
}
export function planIngredientRefresh(raws,items,ids,removeCustom=false,preferred=[]){
 const expected=new Set(raws.map(r=>r.id)),used=new Set(),updates=[],creates=[],deletes=[],moves=[];
 for(const raw of raws){
  const matches=items.filter(i=>!used.has(i.id)&&ingredientSeedId(i)===raw.id);
  const keep=matches.find(i=>preferred.includes(i.uuid))||matches.find(i=>i.folder?.id===ids[ingredientGroup(raw)])||matches[0];
  const folder=ids[ingredientGroup(raw)];
  if(!folder)throw Error('Missing ingredient folder for '+raw.name);
  if(keep){used.add(keep.id);updates.push({item:keep,raw,folder});}
  else creates.push({raw,folder});
  for(const duplicate of matches)if(duplicate!==keep){used.add(duplicate.id);deletes.push(duplicate);}
 }
 for(const item of items){
  if(used.has(item.id))continue;
  const id=ingredientSeedId(item);
  if((isBundledIngredient(id)&&!expected.has(id))||removeCustom){deletes.push(item);continue;}
  if(item.folder?.id!==ids.Custom)moves.push(item);
 }
 return {updates,creates,deletes,moves};
}
export function ingredientTemplate(raw,folder,map){
 return {name:raw.name,type:'loot',folder,img:culinaryIcon(raw.rarity),system:{quantity:1,rarity:mealRarity(raw.rarity),price:{value:raw.value,denomination:'gp'},description:{value:'<p>'+esc(raw.description)+'</p><p><strong>Native origin:</strong> '+esc(raw.cultures.join(', '))+'</p><p><strong>Prepare into one of:</strong></p><ul>'+raw.reagents.map(k=>'<li>@UUID['+map.reagents[k]+']{'+k.replace('_',' ')+'}</li>').join('')+'</ul>'}},flags:{[MID]:{culinaryIngredientId:raw.id,culinaryCultures:raw.cultures,alchemyTier:raw.rarity}}};
}
let ingredientRefreshInProgress=false;
export async function refreshIngredientCatalogue(removeCustom,refreshDirectories){
 if(!game.user?.isGM)throw Error('GM only.');
 if(ingredientRefreshInProgress)throw Error('Ingredient refresh is already in progress.');
 ingredientRefreshInProgress=true;
 try{
  const map=game.settings.get(MID,'mappings')||{},cfg=game.settings.get(MID,'directoryConfig')||{};
  const raws=[...STANDARD_CULINARY_MATERIALS,...(await readData('cooking-ingredients.json')).ingredients];
  if(raws.length<=STANDARD_CULINARY_MATERIALS.length||new Set(raws.map(r=>r.id)).size!==raws.length)throw Error('Incomplete or duplicate bundled ingredient data; refresh aborted.');
  const missing=[...new Set(raws.flatMap(r=>r.reagents))].filter(k=>!map.reagents?.[k]);
  if(missing.length)throw Error('Map shared reagents first: '+missing.join(', '));
  const ids=await ensureIngredientFolders(),scope=descendantFolderIds(ids.root,folders()),expected=new Set(raws.map(r=>r.id));
  // Recover only previously flagged bundled imports outside this root; never
  // identify an unrelated herb by name or touch an embedded inventory Item.
  const items=(game.items?.contents||[]).filter(i=>!i.parent&&(scope.includes(i.folder?.id)||expected.has(ingredientSeedId(i))||retiredCulinaryId(ingredientSeedId(i))));
  const preferred=Object.values(map.herbs||{});
  const plan=planIngredientRefresh(raws,items,ids,removeCustom,preferred);
  const details='<p>Restore '+plan.updates.length+' bundled ingredients, create '+plan.creates.length+', move '+plan.moves.length+' custom Items, and remove '+plan.deletes.length+' obsolete, duplicate or explicitly selected custom templates. Bundled ingredient changes will be reset. Character inventories and external compendiums are untouched.</p>';
  const list=plan.deletes.length?'<ul>'+plan.deletes.map(i=>'<li>'+esc(i.name)+'</li>').join('')+'</ul>':'';
  const yes=await foundry.applications.api.DialogV2.confirm({window:{title:'Refresh Cooking Ingredients'},content:details+list,yes:{label:'Refresh from Module'},no:{label:'Cancel'},rejectClose:false});
  if(!yes)return 'Refresh cancelled.';
  for(const {item,raw,folder} of plan.updates){
   const data=ingredientTemplate(raw,folder,map);delete data.type;
   await item.update(data,{diff:false,recursive:false});
   const oldEffects=Array.from(item.effects||[]).map(e=>e.id);if(oldEffects.length)await item.deleteEmbeddedDocuments('ActiveEffect',oldEffects);
  }
  const created=plan.creates.length?await Item.createDocuments(plan.creates.map(({raw,folder})=>ingredientTemplate(raw,folder,map))):[];
  for(const item of plan.moves)await item.update({folder:ids.Custom});
  if(plan.deletes.length)await Item.deleteDocuments(plan.deletes.map(i=>i.id));
  await refreshDirectories({...cfg,cookingFolderId:ids.root});
  return created.length+' created, '+plan.updates.length+' restored, '+plan.moves.length+' moved to Custom, '+plan.deletes.length+' removed. Ingredient sources refreshed.';
 }finally{ingredientRefreshInProgress=false;}
}
export async function importCookingIngredients(_mode,refreshDirectories){return refreshIngredientCatalogue(false,refreshDirectories);}
export async function copyCustomIngredient(doc,refreshDirectories){
 if(!game.user?.isGM||!doc||doc.documentName!=='Item')throw Error('GM only; drop an Item.');
 const ids=await ensureIngredientFolders(),data=doc.toObject();delete data._id;delete data.sort;delete data.ownership;
 data.folder=ids.Custom;data.name=doc.name+' (Custom)';data.flags??={};data.flags[MID]??={};
 data.flags[MID].culinaryIngredientId='cook-custom-ingredient-'+foundry.utils.randomID(14);
 const created=await Item.create(data);
 await refreshDirectories({...game.settings.get(MID,'directoryConfig'),cookingFolderId:ids.root});return created;
}

const ability={Strength:'str',Dexterity:'dex',Constitution:'con',Intelligence:'int',Wisdom:'wis',Charisma:'cha'};
const skills={Athletics:'ath',Stealth:'ste',Survival:'sur',Perception:'prc',Insight:'ins'};
export function buffChanges(text){
 const s=String(text),out=[],add=(key,value,mode=2)=>out.push({key,value:String(value),mode,priority:20});
 let m;
 if((m=s.match(/^\+(\d+) on (Strength|Dexterity|Constitution|Intelligence|Wisdom|Charisma) ability checks$/i)))add('system.abilities.'+ability[m[2]]+'.bonuses.check',m[1]);
 else if(/^\+\d+ on /.test(s)&&!/(while|in darkness)/i.test(s)){
  const n=s.match(/^\+(\d+)/)[1];for(const x of s.matchAll(/\((Athletics|Stealth|Survival|Perception|Insight)\)/g))add('system.skills.'+skills[x[1]]+'.bonuses.check',n);
 }else if((m=s.match(/^\+(\d+) ft Speed$/i)))add('system.attributes.movement.walk',m[1]);
 else if((m=s.match(/^resistance to (Poison|Cold) damage$/i)))add('system.traits.dr.value',m[1].toLowerCase());
 else if((m=s.match(/^immunity to (Poisoned|Frightened)$/i)))add('system.traits.ci.value',m[1].toLowerCase());
 else if((m=s.match(/^Maximum(?: and current|\/current) HP \+(\d+)$/i)))add('system.attributes.hp.bonuses.overall',m[1]);
 else if((m=s.match(/^Advantage on (Strength|Dexterity|Constitution|Intelligence|Wisdom|Charisma) sav(?:es|ing throws)$/i)))add('flags.midi-qol.advantage.ability.save.'+ability[m[1]],1);
 else if(/^Advantage on Initiative(?: rolls)?$/i.test(s))add('flags.dnd5e.initiativeAdv',1,5);
 return out;
}
export function buffEffect(text,tier,img=MEAL_ICON){
 const name=stripMealDuration(text,tier);
 if(/^regain\b.*\bHP\b/i.test(name)||/^\+\d+ temporary HP/i.test(name))return null;
 const changes=buffChanges(name);
 return {name,img,disabled:false,transfer:false,duration:{seconds:effectDuration(text,tier)},changes,flags:{[MID]:{cookingBuffEffect:true,cookingDurationCap:effectDuration(text,tier)<MEAL_DURATION[tier]?effectDuration(text,tier):null,manual:!changes.length,description:name}}};
}
export function recipeEffects(recipe,source=null){
 const parts=String(recipe.effects||'').split(';').map(x=>x.trim()).filter(Boolean);
 if(isBundledMeal(recipe))return parts.map(part=>buffEffect(part,recipe.tier,mealIcon(recipe.tier))).filter(Boolean);
 const chosen=new Set(recipe.buffIds||[]);
 const mapped=folderItems('buffFolderId').filter(b=>chosen.has(b.getFlag?.(MID,'cookingBuff')?.id)||parts.includes(b.getFlag?.(MID,'cookingBuff')?.name));
 const effects=[];
 for(const part of parts){
  const item=mapped.find(b=>b.getFlag?.(MID,'cookingBuff')?.name===part);
  const existing=[...(item?.effects||[])].filter(e=>!e.getFlag?.(MID,'cookingBuffEffect'));
  if(existing.length){for(const effect of existing){const d=effect.toObject?effect.toObject():structuredClone(effect);delete d._id;d.transfer=false;d.duration={seconds:effectDuration(part,recipe.tier)};d.flags??={};d.flags[MID]={...(d.flags[MID]||{}),cookingDurationCap:effectDuration(part,recipe.tier)<MEAL_DURATION[recipe.tier]?effectDuration(part,recipe.tier):null};effects.push(d);}}
  else {const effect=buffEffect(part,recipe.tier,item?.img||mealIcon(recipe.tier));if(effect)effects.push(effect);}
 }
 // Preserve explicitly hand-authored automation on mapped meals, replacing only
 // the module-generated effects with current definitions.
 const custom=[...(source?.effects||[])].filter(e=>!e.getFlag?.(MID,'cookingBuffEffect')).map(e=>{const d=e.toObject?e.toObject():structuredClone(e);delete d._id;d.transfer=false;d.duration={seconds:mealEffectDuration(d,recipe.tier)};return d;});
 return custom.length?custom:effects;
}
// The selected meal folder is a dedicated root, with three direct children.
export async function ensureMealFolders(){
 if(!game.user?.isGM)throw Error('GM only.');
 const root=await ensureFolder('mealFolderId','Cooking Meals');
 const cfg=cookingConfig(),dirs=game.settings.get(MID,'directoryConfig')||{};
 if([cfg.buffFolderId,dirs.herbFolderId,dirs.reagentFolderId,dirs.potionFolderId,dirs.creatureFolderId,dirs.cookingFolderId].includes(root))throw Error('Use a dedicated Cooking Meals root folder.');
 const ids={root};
 for(const name of ['General','Wraeclast','Custom']){
  const existing=folders().find(f=>f.name===name&&(f.folder?.id||f.parent?.id||f._source?.folder)===root);
  ids[name]=(existing||await Folder.create({name,type:'Item',folder:root})).id;
 }
 return ids;
}
const mealRecipe=item=>item.getFlag?.(MID,'cookingRecipe')||item.flags?.[MID]?.cookingRecipe;
const scopedItems=ids=>(game.items?.contents||[]).filter(i=>!i.parent&&ids.includes(i.folder?.id));
export function planMealRefresh(samples,catalog,items,ids,removeCustom=false){
 const expected=new Map(samples.map(r=>[r.id,r])),known=new Map(catalog.map(r=>[r.id,r]));
 const used=new Set(),updates=[],creates=[],deletes=[],moves=[];
 // Prefer the existing catalogued UUID when it really has the same ID.
 // Fall back to stable IDs, never ambiguous display names.
 for(const r of samples){
  const prior=known.get(r.id);
  const matches=items.filter(i=>!used.has(i.id)&&(mealRecipe(i)?.id===r.id||(prior?.outputUuid===i.uuid&&!mealRecipe(i))));
  const keep=matches.find(i=>i.uuid===prior?.outputUuid)||matches[0];
  const recipe={...r,enabled:prior?.enabled??mealRecipe(keep||{})?.enabled??r.enabled??true};
  if(keep){used.add(keep.id);updates.push({item:keep,recipe,folder:ids[mealGroup(recipe)]});}
  else creates.push({recipe,folder:ids[mealGroup(recipe)]});
  for(const dup of matches)if(dup!==keep&&!used.has(dup.id)){used.add(dup.id);deletes.push(dup);}
 }
 for(const i of items){
  if(used.has(i.id))continue;
  const r=mealRecipe(i);
  if(r&&isBundledMeal(r)&&!expected.has(r.id)){deletes.push(i);continue;}
  if(removeCustom){deletes.push(i);continue;}
  if(i.folder?.id!==ids.Custom)moves.push(i);
 }
 return {updates,creates,deletes,moves};
}
function mealTemplate(recipe,folder){
 return {name:recipe.name,type:'consumable',folder,img:mealIcon(recipe.tier),
  system:{quantity:1,rarity:mealRarity(recipe.tier),description:{value:mealDescription(recipe)},activities:{}},
  effects:recipeEffects(recipe),flags:{[MID]:{cookingRecipe:recipe}}};
}
export async function refreshMealCatalogue(removeCustom=false){
 const ids=await ensureMealFolders(),samples=[...DEFAULT_RECIPES,...(await readData('cooking-recipes.json')).recipes].map(r=>({...r,culture:r.culture||'General',foodUnits:r.foodUnits??r.portions,enabled:r.enabled!==false,flavor:mealFlavor(r)}));
 if(!samples.length||new Set(samples.map(r=>r.id)).size!==samples.length)throw Error('Incomplete bundled meal catalogue; refresh aborted.');
 const catalog=cookingRecipes(),items=scopedItems(Object.values(ids));
 const plan=planMealRefresh(samples,catalog,items,ids,removeCustom);
 if(plan.deletes.length){
  const yes=await foundry.applications.api.DialogV2.confirm({window:{title:'Refresh Cooking Meals'},content:'<p>Restore bundled recipes and delete '+plan.deletes.length+' obsolete, duplicate or explicitly selected custom templates? Character inventory and external compendiums are untouched.</p><ul>'+plan.deletes.map(i=>'<li>'+esc(i.name)+'</li>').join('')+'</ul>',yes:{label:'Refresh and remove'},no:{label:'Cancel'},rejectClose:false});
  if(!yes)return 'Refresh cancelled.';
 }
 const saved=[];
 for(const {item,recipe,folder} of plan.updates){
  const data=mealTemplate(recipe,folder),effects=data.effects;delete data.effects;delete data.type;
  // Replace authored system data, flags and embedded effects, but not identity,
  // ownership, folder membership outside the dedicated root or actor inventory.
  await item.update(data,{diff:false,recursive:false});
  const oldIds=Array.from(item.effects||[]).map(e=>e.id);
  if(oldIds.length)await item.deleteEmbeddedDocuments('ActiveEffect',oldIds);
  if(effects.length)await item.createEmbeddedDocuments('ActiveEffect',effects);
  saved.push({...recipe,outputUuid:item.uuid});
 }
 const created=plan.creates.length?await Item.createDocuments(plan.creates.map(({recipe,folder})=>mealTemplate(recipe,folder))):[];
 for(let i=0;i<created.length;i++)saved.push({...plan.creates[i].recipe,outputUuid:created[i].uuid});
 for(const item of plan.moves)await item.update({folder:ids.Custom});
 if(plan.deletes.length)await Item.deleteDocuments(plan.deletes.map(i=>i.id));
 const removed=new Set(plan.deletes.map(i=>i.uuid)),keptItems=scopedItems([ids.Custom]);
 const custom=new Map(catalog.filter(r=>!isBundledMeal(r)&&!removed.has(r.outputUuid)).map(r=>[r.id,r]));
 for(const item of keptItems){const r=recipeFromItem(item);if(r&&!isBundledMeal(r)&&!removed.has(item.uuid)&&(!custom.has(r.id)||custom.get(r.id).outputUuid===item.uuid))custom.set(r.id,r);}
 // Remove stale local UUIDs; keep explicitly mapped external custom sources.
 for(const [id,r] of custom)if(r.outputUuid?.startsWith('Item.')&&!worldItemFromUuid(r.outputUuid))custom.delete(id);
 await game.settings.set(MID,'cookingRecipes',[...saved,...custom.values()]);
 return created.length+' created, '+plan.updates.length+' restored, '+plan.moves.length+' moved to Custom, '+plan.deletes.length+' removed.';
}
export async function duplicateMealRecipe(recipe){
 if(!game.user?.isGM||!recipe)throw Error('Select a recipe to duplicate.');
 const copy={...structuredClone(recipe),id:'cook-custom-'+foundry.utils.randomID(14),name:recipe.name+' (Custom)',generated:false,sourceRecipeId:recipe.id};
 delete copy.outputUuid;return saveWorldMealRecipe(copy,recipe.outputUuid);
}
export async function validateMealCatalogue(){
 const cfg=cookingConfig(),root=cfg.mealFolderId,expected=[...DEFAULT_RECIPES,...(await readData('cooking-recipes.json')).recipes],catalog=cookingRecipes(),issues=[];
 const children=Object.fromEntries(folders().filter(f=>(f.folder?.id||f.parent?.id||f._source?.folder)===root).map(f=>[f.name,f.id]));
 const items=scopedItems([root,...Object.values(children)].filter(Boolean));
 for(const r of expected){
  const docs=items.filter(i=>mealRecipe(i)?.id===r.id),rows=catalog.filter(x=>x.id===r.id);
  if(docs.length!==1)issues.push(r.name+': '+docs.length+' templates');
  if(rows.length!==1||!docs.some(i=>i.uuid===rows[0]?.outputUuid))issues.push(r.name+': missing or stale catalogue link');
  if(docs.some(i=>i.folder?.id!==children[mealGroup(r)]))issues.push(r.name+': incorrect folder');
 }
 for(const r of catalog)if(!isBundledMeal(r)&&!await documentFromUuid(r.outputUuid))issues.push(r.name+': missing custom output');
 return issues;
}
const identityFor=(kind,item)=>kind==='ingredients'?item.getFlag?.(MID,'culinaryIngredientId'):item.getFlag?.(MID,kind==='meals'?'cookingRecipe':'cookingBuff')?.id;
export async function refreshCookingCatalogue(kind,removeCustom,refreshDirectories){
 if(!game.user?.isGM)throw Error('GM only.');
 if(!['ingredients','meals','buffs'].includes(kind))throw Error('Unknown Cooking catalogue.');
 if(kind==='meals')return refreshMealCatalogue(removeCustom);
 if(kind==='ingredients')return refreshIngredientCatalogue(removeCustom,refreshDirectories);
 let folder,templates=[];
 {
  folder=game.folders.get(await ensureFolder('buffFolderId','Cooking Buffs'));
  const {buffs}=await readData('cooking-buffs.json');
  templates=buffs.map(b=>{const tier=b.rarities?.[0]||'common',effect=buffEffect(b.name,tier);return {id:b.id,data:{name:stripMealDuration(b.name,tier),type:'feat',folder:folder.id,img:'icons/magic/life/heart-hand-gold-green.webp',system:{description:{value:'<p>'+esc(stripMealDuration(b.description,tier))+'</p><p>Duration depends on meal rarity: Common 1 hour; Rare 8 hours; Exotic 24 hours. Healing is instantaneous.</p>'}},effects:effect?[effect]:[],flags:{[MID]:{cookingBuff:b}}}};});
 }
 const cfg=cookingConfig(),dirs=game.settings.get(MID,'directoryConfig')||{};
 const other=[cfg.mealFolderId,cfg.buffFolderId,dirs.herbFolderId,dirs.reagentFolderId,dirs.potionFolderId,dirs.creatureFolderId,dirs.cookingFolderId].filter(Boolean);
 if(other.filter(id=>id===folder.id).length>1)throw Error('Use a dedicated folder before refreshing this catalogue.');
 const result=await refreshCatalogue({folderId:folder.id,templates,identity:i=>identityFor(kind,i),managed:i=>{
  const id=identityFor(kind,i);return Boolean(id&&(kind==='ingredients'?id.startsWith('cook-raw-')||id.startsWith('cook-default-'):kind==='meals'?id.startsWith('standard-')||id.startsWith('cook-')&&!i.getFlag?.(MID,'cookingRecipe')?.generated&&!id.startsWith('cook-custom-'):id.startsWith('buff-')&&!id.startsWith('buff-custom-')));
 },removeCustom,label:'Cooking '+kind,onUpdate:async(item,patch)=>{
  if(kind==='buffs'&&item.effects?.size){const ids=Array.from(item.effects).map(e=>e.id);if(ids.length)await item.deleteEmbeddedDocuments('ActiveEffect',ids);}
 }});
 if(result.cancelled)return refreshSummary(result);

 return refreshSummary(result);
}
export async function migrateCookingDurations(){
 if(!game.user?.isGM)return;
 for(const item of game.items?.contents||[]){
  const recipe=item.getFlag?.(MID,'cookingRecipe'),buff=item.getFlag?.(MID,'cookingBuff');
  if(recipe){
   const description=String(item.system?.description?.value||'');
   const patch={effects:recipeEffects(recipe,item)};
   if(!/Effect duration:|Instantaneous on consumption:/i.test(description))patch['system.description.value']=description+'<p><strong>Effect duration:</strong> '+durationLabel(MEAL_DURATION[recipe.tier])+'.</p><p><strong>Eating time:</strong> '+durationLabel(MEAL_EAT_TIME[recipe.tier])+'.</p>';
   await item.update(patch);
  }else if(buff){
   const effect=buffEffect(buff.name,buff.rarities?.[0]||'common',item.img);
   if(!item.effects?.size&&effect)await item.update({effects:[effect],'system.description.value':String(item.system?.description?.value||'')+'<p>Duration: Common 1 hour; Rare 8 hours; Exotic 24 hours. Set on the finished meal.</p>'});
  }
 }
}
