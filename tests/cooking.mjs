import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {cookingReagentValue,planCooking,planCustomCooking,unitsFor,groupCookingReagents,cookingBatchGroups,allocateCookingReagents} from '../scripts/cooking.mjs';
import {validateBuffCatalog,rollBuffs,eligibleBuffs,validateExperimentalCost,rollExperimentalBuffs} from '../scripts/cooking-generator.mjs';
import {mealRarity,mealDescription,folderItems,mealTimingDescription,MEAL_ICON,needsCookingIcon,buffEffect,buffChanges} from '../scripts/cooking-sources.mjs';
import {biomeTable,discoveryTable,linkBiomeRegistry} from '../scripts/gathering.mjs';

const data=JSON.parse(readFileSync(new URL('../data/cooking-recipes.json',import.meta.url),'utf8'));
const buffData=JSON.parse(readFileSync(new URL('../data/cooking-buffs.json',import.meta.url),'utf8'));
const validation=validateBuffCatalog(data.recipes,buffData.buffs);
assert.deepEqual(validation,[],'Every sample meal must be a legal, non-zero-probability outcome of the same weighted buff table');
assert.ok(buffData.buffs.length>50,'Organic buff catalogue derived from samples');
assert.equal(data.recipes.length,54,'Seed all 54 cultural recipes');
assert.equal(new Set(data.recipes.map(x=>x.id)).size,54,'Stable unique IDs');
assert.equal(new Set(data.recipes.map(x=>x.culture)).size,9,'Nine cuisines');
const tiers={common:0,rare:0,exotic:0};
for(const r of data.recipes){
 tiers[r.tier]++;
 assert.equal(r.portions,{common:1,rare:2,exotic:5}[r.tier],r.name+' default portions');
 assert.equal(r.foodUnits,r.portions,r.name+' food units');
 assert.ok(r.effects);
 for(const [key,n] of Object.entries(r.cost)){
  assert.match(key,/^(common|rare|exotic)_(curative|poisonous|reactive)$/);
  assert.ok(Number.isSafeInteger(n)&&n>0);
 }
 if(!Object.keys(r.cost).length){
  assert.equal(r.public,true,'Free basic recipes are public');
  assert.match(r.effects,/^\+1 temporary HP/,'No free healing');
 }else assert.equal(r.public,false,'Magical recipes are learned by actor');
}
assert.deepEqual(tiers,{common:27,rare:18,exotic:9});
assert.equal(cookingReagentValue({rare_curative:1,common_reactive:2}),155);
globalThis.game={items:{get:()=>null}};
const item=(id,name,quantity,price,sourceId)=>({
 id,uuid:'Actor.a.Item.'+id,name,type:'loot',
 system:{quantity,price:{value:price}},flags:{core:{sourceId}},
 getFlag:()=>undefined
});
const actor=items=>({items});
const ration=item('ration','Rations',4,1,'Item.rations');
const herb=item('h','Common Curative',3,15,'Item.curative');
const rare=item('r','Rare Curative',1,125,'Item.rare');
const mappings={reagents:{common_curative:'Item.curative',rare_curative:'Item.rare'}};
const cfg={capacity:5,foodSources:[{uuid:'Item.rations',name:'Rations',units:1}]};
const meal={id:'example',tier:'rare',portions:2,foodUnits:2,cost:{common_curative:3}};
let plan=planCooking(actor([ration,herb]),meal,1,mappings,[],cfg);
assert.equal(plan.portions,2);
assert.equal(plan.dc,15);
assert.equal(plan.totalValue,47);
assert.deepEqual(plan.consume,[{id:'ration',quantity:2},{id:'h',quantity:3}]);
plan=planCooking(actor([ration,rare]),meal,1,mappings,[],cfg);
assert.deepEqual(plan.consume,[{id:'ration',quantity:2},{id:'r',quantity:1}]);
assert.equal(plan.totalValue,127,'A rare reagent can replace three common of the same colour');
assert.throws(()=>planCooking(actor([ration,herb]),meal,3,mappings,[],cfg),/capacity|supports/);
const dual=item('dual','Special Ration',1,15,'Item.curative');
assert.throws(()=>planCooking(actor([dual]),{...meal,tier:'common',portions:1,foodUnits:1,cost:{common_curative:1}},1,mappings,[],{capacity:5,foodSources:[{uuid:'Item.curative',name:'Special Ration',units:1}]}),/Missing/,'One unit cannot be used as food and reagent');
assert.equal(unitsFor(ration,cfg),1);
assert.equal(unitsFor(item('other','Generic Food',2,1,'Item.other'),cfg),0,'Unmapped generic food is not accepted');
const custom=planCustomCooking(actor([ration,herb]),'common',[{id:'h',key:'common_curative',quantity:1}],mappings,[],cfg);
assert.equal(custom.cost.common_curative,1);
assert.equal(custom.consume.find(x=>x.id==='h').quantity,1);
const otherFood=item('other-food','Other Food',10,1,'Item.other-food');
const batchCfg={...cfg,capacity:10,foodSources:[...cfg.foodSources,{uuid:'Item.other-food',name:'Other Food',units:1}]};
const expBatch=planCustomCooking(actor([ration,otherFood,herb]),'rare',[{id:'h',key:'common_curative',quantity:2}],mappings,[],batchCfg,2,'other-food');
assert.equal(expBatch.portions,4);
assert.deepEqual(expBatch.cost,{common_curative:1},'Discovered recipe stores per-recipe cost');
assert.deepEqual(expBatch.consume,[{id:'other-food',quantity:4},{id:'h',quantity:2}]);
assert.equal(expBatch.reagentValue,30);
assert.throws(()=>planCustomCooking(actor([ration,otherFood,herb]),'rare',[{id:'h',key:'common_curative',quantity:2}],mappings,[],batchCfg,3,'ration'),/Food Supply/,'Cannot silently substitute another base food');
assert.throws(()=>planCustomCooking(actor([ration,herb]),'common',[{id:'h',key:'common_curative',quantity:1}],mappings,[],cfg,2,'ration'),/divide evenly/);
assert.throws(()=>planCustomCooking(actor([ration,herb]),'common',[],mappings,[],cfg,1,'invalid'),/Food Supply/);
assert.throws(()=>planCustomCooking(actor([ration,herb]),'exotic',[],mappings,[],cfg,2,'ration'),/capacity|supports/);
const pooled=groupCookingReagents([{item:herb,key:'common_curative',quantity:2},{item:{...herb,id:'h2'},key:'common_curative',quantity:3},{item:rare,key:'rare_curative',quantity:1}]);
assert.equal(pooled.length,2,'Cooking groups reagent stacks by one of nine categories');
assert.equal(pooled[0].available,5,'Combined slider has correct inventory maximum');
assert.deepEqual(pooled[0].stacks.map(r=>r.quantity),[2,3]);
assert.equal(allocateCookingReagents(pooled,{common_curative:2},2).reduce((n,r)=>n+r.quantity,0),4);
assert.throws(()=>allocateCookingReagents(pooled,{common_curative:2},3),/Missing/,'Never silently reduce assigned reagents');
assert.equal(cookingBatchGroups([{item:herb,key:'common_curative',quantity:2},{item:{...herb,id:'h2'},key:'common_curative',quantity:3}],2)[0].maxPerBatch,2);

assert.throws(()=>validateExperimentalCost('rare',{common_curative:1,rare_curative:1}),/one reagent rarity/);
assert.throws(()=>validateExperimentalCost('common',{common_curative:3}),/at most/);
assert.equal(rollExperimentalBuffs(buffData.buffs,'common',{common_curative:2},()=>0.2).buffs.length,2);
const result=rollBuffs(buffData.buffs,'rare',{common_curative:3,common_reactive:3},()=>0.2);
assert.ok(result.buffs.length>0);
assert.throws(()=>rollBuffs([], 'rare',{common_curative:1}),/No legal/);
const culinary=JSON.parse(readFileSync(new URL('../data/cooking-ingredients.json',import.meta.url),'utf8'));
assert.equal(culinary.ingredients.length,63,'63 unique cultural raw ingredients available for standard reagent preparation');
assert.ok(culinary.ingredients.every(i=>i.reagents.every(k=>/^(common|rare|exotic)_(curative|poisonous|reactive)$/.test(k))));
assert.equal(new Set(culinary.ingredients.map(i=>i.id)).size,63,'Stable distinct raw ingredient IDs');
assert.equal(culinary.ingredients.filter(x=>x.origin?.startsWith('additional')).length,27,'27 supplementary culinary concepts');
const biomes=[{id:'culinary',name:'Rare Cavecap',sourceUuid:'Item.culinary',materialType:'cooking',biomes:['Forest'],rarity:'rare',reagents:['rare_reactive'],gatherWeight:1},
 {id:'herb',name:'Forest Herb',sourceUuid:'Item.herb',biomes:['Forest'],rarity:'common',reagents:['common_curative'],gatherWeight:1}];
const enriched=linkBiomeRegistry(biomes,{herbs:[]});
assert.deepEqual(enriched[0].biomes,[],'Cooking ingredients cannot inherit gatherable biomes');
assert.equal(biomeTable(biomes,'Forest').length,1,'Cooking ingredients do not affect gather weights even when misconfigured');
assert.equal(discoveryTable(biomes,'Forest','rare').length,0,'Cooking ingredients never enter herb discovery tables');

const raw=item('raw','Blazing Star',8,400,'Item.blazing');
const rawMapped={...mappings,herbs:{herb1:'Item.blazing'},herbNames:{herb1:'Blazing Star'}};
const herbEntry=[{id:'herb1',name:'Blazing Star',reagents:['exotic_curative'],rarity:'exotic'}];
assert.throws(()=>planCooking(actor([ration,raw]),{...meal,portions:1,foodUnits:1,cost:{common_curative:1}},1,rawMapped,herbEntry,cfg),/Missing .*common curative/,'Raw herbs cannot be used directly in Cooking');
assert.throws(()=>planCustomCooking(actor([ration,raw]),'common',[{id:'raw',key:'exotic_curative',quantity:1}],rawMapped,herbEntry,cfg),/not mapped/,'Raw herbs cannot be used in custom Cooking');
assert.equal(mealRarity('common'),'common');
assert.equal(mealRarity('rare'),'rare');
assert.equal(mealRarity('exotic'),'veryRare');
globalThis.foundry={utils:{escapeHTML:x=>String(x)}};
const flavor=mealDescription(data.recipes[0]);
assert.match(flavor,/Imperial Azmeri/);
assert.match(flavor,/Origin:/);
assert.match(mealTimingDescription({tier:'rare',effects:'+1 to Strength checks; Regain 1d6 HP'}),/8 hours/);
assert.match(mealTimingDescription({tier:'rare',effects:'+1 to Strength checks; Regain 1d6 HP'}),/Instantaneous on consumption/);
assert.ok(!culinary.ingredients.some(i=>i.name.toLowerCase()==='glowcap'));
assert.ok(needsCookingIcon('icons/skills/trades/cooking-pot-meal-orange.webp'));
assert.ok(!needsCookingIcon(MEAL_ICON));
assert.equal(buffEffect('+5 ft Speed','rare').duration.seconds,28800);
assert.equal(buffEffect('+5 ft Speed','exotic').changes[0].value,'5');
assert.equal(buffEffect('Regain 2d8 HP','rare'),null);
assert.equal(buffChanges('resistance to Poison damage')[0].key,'system.traits.dr.value');

globalThis.game={settings:{get:()=>({})},items:{contents:[{name:'Unfiled item'}]}};
assert.deepEqual(folderItems('buffFolderId'),[],'Unconfigured cooking folders never scan unrelated root Items');
console.log('Cooking data and allocation checks passed.');

const {visibleRecipe,prepareCookingVisibility,discoveredRecipeOwnership}=await import('../scripts/cooking-sources.mjs');
const {cookingRecipesFor,canCookRecipe,cookingView}=await import('../scripts/cooking.mjs');
const observer={id:'u',isGM:false},otherUser={id:'v',isGM:false};
const recipes=[{...meal,id:'allowed',name:'Known Stew',outputUuid:'Item.allowed',effects:'+1 temporary HP'},
 {...meal,id:'hidden',name:'Secret Stew',outputUuid:'Item.hidden',effects:'+1 temporary HP'},
 {...meal,id:'limited',name:'Limited Stew',outputUuid:'Item.limited',effects:'+1 temporary HP'},
 {...meal,id:'disabled',name:'Disabled Stew',enabled:false,outputUuid:'Item.allowed'}];
let allowed=true;
const docs={allowed:{img:MEAL_ICON,testUserPermission:(u,level)=>u.id==='u'&&allowed&&level==='OBSERVER'},hidden:{testUserPermission:()=>false},limited:{testUserPermission:(u,level)=>level==='LIMITED'}};
globalThis.game={user:observer,settings:{get:(mid,key)=>key==='cookingRecipes'?recipes:key==='cookingConfig'?cfg:{}},items:{get:id=>docs[id]}};
assert.deepEqual(cookingRecipesFor(null).map(r=>r.id),['allowed']);
assert.equal(visibleRecipe(recipes[0],otherUser),false);
assert.deepEqual(discoveredRecipeOwnership(observer),{default:0,u:2});
assert.equal(discoveredRecipeOwnership({id:'gm',isGM:true}),undefined);
assert.equal(canCookRecipe(actor([ration,herb]),meal,mappings,[],cfg,true),true);
assert.equal(canCookRecipe(actor([]),meal,mappings,[],cfg,true),false);
assert.equal(canCookRecipe(actor([ration,herb]),meal,mappings,[],cfg,false),false);
const emptyItems=[];emptyItems.get=()=>null;
const view={actor:{items:emptyItems,system:{tools:{}}},services:{mappings:()=>mappings,herbs:[]}};
assert.match(cookingView(view),/Known Stew/);
assert.match(cookingView(view),/Requirements not met/);
assert.doesNotMatch(cookingView(view),/Secret Stew|Limited Stew|Disabled Stew/);
view.cookingCraftableOnly=true;
assert.doesNotMatch(cookingView(view),/Known Stew/);
view.cookingCraftableOnly=false;allowed=false;
assert.doesNotMatch(cookingView(view),/Known Stew/);

const {planMealRefresh,mealIcon,mealGroup,effectDuration,mealEffectDuration,DEFAULT_RECIPES}=await import('../scripts/cooking-sources.mjs');
const samples=[...data.recipes,...DEFAULT_RECIPES];
assert.equal(new Set(samples.map(r=>r.name)).size,60);
assert.equal(new Set(['common','rare','exotic'].map(mealIcon)).size,3);
for(const tier of ['common','rare','exotic'])assert.match(readFileSync(new URL('../assets/cooking/'+tier+'.svg',import.meta.url),'utf8'),/<svg/);
assert.ok(!buffData.buffs.some(b=>/draft|GM adjudicates|narrower than|no blanket/i.test(b.name)));
const short=buffEffect('Tremorsense 10 ft for 1 hour after finishing, only for creatures touching the same continuous solid surface','rare');
assert.equal(short.duration.seconds,3600);
assert.equal(mealEffectDuration(short,'rare'),3600);
assert.match(mealTimingDescription({tier:'rare',effects:short.name}),/1 hour after finishing/);
const ids={root:'root',General:'gen',Wraeclast:'wr',Custom:'custom'};
const sample=data.recipes[0],customRecipe={id:'cook-custom-test',name:'Custom',generated:true};
const doc=(id,r,folder)=>({id,uuid:'Item.'+id,folder:{id:folder},getFlag:()=>r});
const canonical=doc('keep',sample,'root'),dup=doc('dup',sample,'wr'),authored=doc('mine',customRecipe,'root'),unknown=doc('unmapped',null,'wr'),old=doc('old',{id:'cook-obsolete'},'gen');
const migration=planMealRefresh([sample],[{...sample,outputUuid:canonical.uuid,enabled:false}],[dup,canonical,authored,unknown,old],ids);
assert.equal(migration.updates[0].item.id,'keep');assert.equal(migration.updates[0].folder,'wr');
assert.equal(migration.updates[0].recipe.enabled,false);
assert.deepEqual(migration.deletes.map(i=>i.id),['dup','old']);
assert.deepEqual(migration.moves.map(i=>i.id),['mine','unmapped']);
assert.equal(planMealRefresh([sample],[],[authored],ids,true).deletes[0].id,'mine');
assert.equal(mealGroup(DEFAULT_RECIPES[0]),'General');
assert.equal(mealGroup(customRecipe),'Custom');

assert.equal(effectDuration('hold breath for 30 minutes','common'),3600);
assert.equal(effectDuration('once during the meal effect, use an Action to sense magic within 10 ft for 1 minute','exotic'),86400);
assert.equal(effectDuration('Tremorsense 10 ft for 1 hour after finishing','rare'),3600);
const named={...sample,name:'changed',effects:'Tremorsense 10 ft for 1 hour after finishing',tier:'rare'};
const {recipeEffects}=await import('../scripts/cooking-sources.mjs');
assert.equal(recipeEffects(named)[0].duration.seconds,3600);
assert.equal(recipeEffects(named)[0].img,mealIcon('rare'));

const {culinaryIcon,ingredientGroup,descendantFolderIds,planIngredientRefresh,ingredientTemplate,STANDARD_CULINARY_MATERIALS}=await import('../scripts/cooking-sources.mjs');
const rawSeeds=[...STANDARD_CULINARY_MATERIALS,...culinary.ingredients];
assert.equal(rawSeeds.length,69);
assert.equal(rawSeeds.filter(r=>ingredientGroup(r)==='Shared').length,2);
assert.equal(rawSeeds.filter(r=>ingredientGroup(r)==='General').length,6);
assert.equal(new Set(['common','rare','exotic'].map(culinaryIcon)).size,3);
assert.equal(culinaryIcon('veryRare'),culinaryIcon('exotic'));
for(const tier of ['common','rare','exotic'])assert.match(readFileSync(new URL('../assets/cooking/ingredient-'+tier+'.svg',import.meta.url),'utf8'),/<svg/);
const rawSeed=culinary.ingredients[0];
const rawIds={root:'rawroot',Shared:'shared',Custom:'rawcustom'};
const rawDoc=(id,seed,folder)=>({id,uuid:'Item.'+id,folder:{id:folder},getFlag:()=>seed});
const rawKeep=rawDoc('keepraw',rawSeed.id,'rawroot'),rawDuplicate=rawDoc('dupraw',rawSeed.id,'shared'),rawCustom=rawDoc('customraw','cook-custom-ingredient-test','rawroot'),rawUnknown=rawDoc('unknownraw',null,'shared'),retiredRaw=rawDoc('retired','cook-raw-glowcap','rawroot');
const rawPlan=planIngredientRefresh([rawSeed],[rawDuplicate,rawKeep,rawCustom,rawUnknown,retiredRaw],rawIds,false,[rawKeep.uuid]);
assert.equal(rawPlan.updates[0].item.id,'keepraw');assert.equal(rawPlan.updates[0].folder,'shared');
assert.deepEqual(rawPlan.deletes.map(i=>i.id),['dupraw','retired']);
assert.deepEqual(rawPlan.moves.map(i=>i.id),['customraw','unknownraw']);
assert.equal(planIngredientRefresh([rawSeed],[rawCustom],rawIds,true).deletes[0].id,'customraw');
assert.deepEqual(descendantFolderIds('root',[{id:'sub',type:'Item',folder:{id:'root'}},{id:'nested',type:'Item',folder:'sub'},{id:'outside',type:'Item'}]),['root','sub','nested']);
const rawTemplate=ingredientTemplate(rawSeed,'shared',{reagents:{common_reactive:'Item.reagent'}});
assert.equal(rawTemplate.img,culinaryIcon(rawSeed.rarity));assert.match(rawTemplate.system.description.value,/@UUID\[Item.reagent\]/);
assert.equal(rawTemplate.flags['alchemy-workbench'].culinaryIngredientId,rawSeed.id);
