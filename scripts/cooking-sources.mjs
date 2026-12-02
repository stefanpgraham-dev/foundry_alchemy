// World-facing Cooking Item sources and population utilities.
const MID='alchemy-workbench';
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
const DEFAULT_RECIPES=[
 {id:'standard-bread-and-broth',name:'Bread and Broth',tier:'common',portions:1,cost:{},effects:'+1 temporary HP for 1 hour'},
 {id:'standard-herbed-stew',name:'Herbed Stew',tier:'common',portions:1,cost:{common_curative:1},effects:'+3 temporary HP; +1 on Wisdom ability checks'},
 {id:'standard-roast-game',name:'Roast Game',tier:'rare',portions:2,cost:{common_curative:2,common_reactive:1},effects:'+8 temporary HP; +1 on Wisdom ability checks'},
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
  '<p><strong>Effects:</strong> '+esc(recipe.effects||'None')+'</p>';
}
export async function populateMeals(mode='default'){
 if(!game.user?.isGM)throw Error('GM only.');
 const folder=await ensureFolder('mealFolderId','Cooking Meals');
 const catalog=cookingRecipes();
 const samples=mode==='wraeclast'?(await readData('cooking-recipes.json')).recipes:DEFAULT_RECIPES;
 const existing=game.items?.contents||[];
 const templates=[],positions=[],updates=[],skipped=[];let amended=0;
 for(const source of samples){
  const recipe={...source,culture:source.culture||'General',foodUnits:source.foodUnits??source.portions,enabled:true,flavor:mealFlavor(source)};
  const saved=catalog.find(r=>r.id===recipe.id);
  const current=saved?.outputUuid?await documentFromUuid(saved.outputUuid):null;
  const inFolder=existing.find(item=>item.folder?.id===folder&&item.getFlag?.(MID,'cookingRecipe')?.id===recipe.id);
  const item=current||inFolder;
  if(item){
   // Repair the legacy v0.9.0 bare-effects Item without overwriting later GM descriptions.
   if(item.uuid.startsWith('Item.')){
    const change={};
    if(item.system?.rarity!==mealRarity(recipe.tier))change['system.rarity']=mealRarity(recipe.tier);
    const text=String(item.system?.description?.value||'').trim();
    if(!text||text==='<p>'+esc(recipe.effects)+'</p>')change['system.description.value']=mealDescription(recipe);
    if(Object.keys(change).length){await item.update(change);amended++;}
   }
   if(!saved?.outputUuid||saved.outputUuid!==item.uuid)updates.push({...recipe,...saved,outputUuid:item.uuid});
   else skipped.push(recipe.id);
  }else{
   templates.push({name:recipe.name,type:'consumable',folder,
    img:'icons/consumables/food/bowl-stew-brown.webp',
    system:{quantity:1,rarity:mealRarity(recipe.tier),description:{value:mealDescription(recipe)}},
    flags:{[MID]:{cookingRecipe:recipe}}});
   positions.push(recipe);
  }
 }
 const docs=templates.length?await Item.createDocuments(templates):[];
 const made=docs.map((doc,i)=>({...positions[i],outputUuid:doc.uuid}));
 const changes=new Map([...updates,...made].map(r=>[r.id,r]));
 if(changes.size)await game.settings.set(MID,'cookingRecipes',
  [...catalog.filter(r=>!changes.has(r.id)),...changes.values()]);
 return {created:made.length,relinked:updates.length,amended,skipped:skipped.length,total:samples.length,folder:game.folders.get(folder)?.name||'Cooking Meals'};
}
export async function linkMealOutput(recipeId,uuid){
 if(!game.user?.isGM)throw Error('Only a GM may map output Items.');
 const doc=await documentFromUuid(uuid);
 if(!doc)throw Error('Drop a World Item or compendium Item.');
 const recipes=cookingRecipes(),recipe=recipes.find(r=>r.id===recipeId);
 if(!recipe)throw Error('Recipe is not in the catalogue.');
 await game.settings.set(MID,'cookingRecipes',recipes.map(r=>r.id===recipeId?{...r,outputUuid:doc.uuid}:r));
}
export async function saveWorldMealRecipe(recipe,sourceUuid=''){
 if(!game.user?.isGM)throw Error('Only a GM may save custom recipes.');
 const folder=await ensureFolder('mealFolderId','Cooking Meals');
 const doc=sourceUuid?await documentFromUuid(sourceUuid):null;
 const chosen=new Set(recipe.buffIds||[]);
 const sourceBuffs=folderItems('buffFolderId').filter(b=>chosen.has(b.getFlag?.(MID,'cookingBuff')?.id));
 const effects=sourceBuffs.flatMap(b=>[...(b.effects||[])].map(effect=>{const data=effect.toObject?effect.toObject():structuredClone(effect);delete data._id;return data;}));
 const item=await Item.create({name:recipe.name,type:'consumable',folder,img:doc?.img||'icons/consumables/food/bowl-stew-brown.webp',effects,
  system:{quantity:1,description:{value:'<p>'+esc(recipe.description||recipe.effects)+'</p>'}},
  flags:{[MID]:{cookingRecipe:recipe}}});
 try{await game.settings.set(MID,'cookingRecipes',[...cookingRecipes(),{...recipe,outputUuid:item.uuid}]);}
 catch(error){try{await item.delete();}catch(rollback){console.error('Cooking recipe cleanup failed',rollback);}throw error;}
 return item;
}

// Culinary raw material Items are imported into the EXISTING Alchemy raw-material
// directory and prepared through the normal Reagent Preparation workflow.
const STANDARD_CULINARY_MATERIALS=[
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
export async function importCookingIngredients(mode,refreshDirectories){
 if(!game.user?.isGM)throw Error('Only GMs can import Cooking ingredients.');
 const raws=mode==='wraeclast'?(await readData('cooking-ingredients.json')).ingredients:STANDARD_CULINARY_MATERIALS;
 const map=game.settings.get(MID,'mappings');
 const missing=[...new Set(raws.flatMap(r=>r.reagents))].filter(k=>!map.reagents?.[k]);
 if(missing.length)throw Error('Map these shared Alchemy reagents before import: '+missing.join(', '));
 const directory=game.settings.get(MID,'directoryConfig')||{};
 let folder=game.folders.get(directory.cookingFolderId);
 if(folder?.id===directory.herbFolderId)folder=null;
 if(!folder){
  folder=game.folders.contents.find(f=>f.type==='Item'&&f.id!==directory.herbFolderId&&f.name==='Alchemy Cooking Raw Materials');
  folder??=await Folder.create({name:'Alchemy Cooking Raw Materials',type:'Item'});
 }
 // Migrate ONLY previous module-imported culinary Items; never move actual herbs
 // based on their name, and preserve original Item IDs and ownership.
 const all=game.items.contents;
 const legacy=all.filter(i=>i.getFlag?.(MID,'culinaryIngredientId')&&i.folder?.id!==folder.id);
 for(const doc of legacy)await doc.update({folder:folder.id});
 const migrated=legacy.length;
 const existing=new Set(all.map(i=>i.getFlag?.(MID,'culinaryIngredientId')).filter(Boolean));
 const queued=new Set();
 const docs=raws.filter(r=>{
  if(existing.has(r.id)||all.some(i=>i.folder?.id===folder.id&&i.name===r.name)||queued.has(r.name))return false;
  queued.add(r.name);return true;
 }).map(r=>{
  const links=r.reagents.map(k=>'<li>@UUID['+map.reagents[k]+']{'+k.replace('_',' ')+'}</li>').join('');
  return {name:r.name,type:'loot',folder:folder.id,img:'icons/consumables/food/herbs-bundle-brown.webp',
   system:{quantity:1,rarity:r.rarity==='exotic'?'veryRare':r.rarity,
    price:{value:r.value,denomination:'gp'},
    description:{value:'<p>'+esc(r.description)+'</p><p><strong>Native origin:</strong> '+esc(r.cultures.join(', '))+'</p>'+
    '<p><strong>Prepare into one of:</strong></p><ul>'+links+'</ul><p>Use Prepare Reagents before cooking.</p>'}},
   flags:{[MID]:{culinaryIngredientId:r.id,culinaryCultures:r.cultures,alchemyTier:r.rarity}}
  };
 });
 if(docs.length)await Item.createDocuments(docs);
 // The Cooking folder is independent from the Herb folder but joins the same
 // reagent preparation scan. Refresh is persisted as part of source discovery.
 await refreshDirectories({...directory,cookingFolderId:folder.id});
 return {created:docs.length,migrated,skipped:raws.length-docs.length,total:raws.length,folder:folder.name};
}

