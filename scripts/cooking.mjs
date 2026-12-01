// Cooking subsystem — initial Foundry v14 pass. Recipes are imported from data/cooking-recipes.json.
// Everything that moves inventory, teaches knowledge or applies meal effects runs on the GM.
import {findMatchedInventory,findHerbs,getQty,identity,normal} from './inventory.mjs';
import {rollBuffs,normalizeBuff,eligibleBuffs,reagentPrice,RECIPE_PORTIONS,validateBuffCatalog} from './cooking-generator.mjs';
import {cookingConfig,cookingRecipes,visibleRecipe,worldItemFromUuid,foodSourceOptions,addFoodSource,removeFoodSource,changeFoodSource,setFolder,folderItems,populateMeals,populateBuffs,linkMealOutput,saveWorldMealRecipe,documentFromUuid} from './cooking-sources.mjs';
const MID='alchemy-workbench';
const PRICE={common:15,rare:125,exotic:400};
const TIER_DC={common:10,rare:15,exotic:20};
const TIER_HOURS={common:0.5,rare:2,exotic:8};
const TIER_EAT={common:60,rare:600,exotic:3600};
const TIER_DURATION={common:3600,rare:28800,exotic:86400};
const escape=value=>foundry.utils.escapeHTML(String(value??''));
export function cookingEnabled(){return game.settings.get(MID,'cookingEnabled')===true;}
export function cookingSettings(){return cookingConfig();}
export function cookingCatalog(){return cookingRecipes();}

export function cookingRecipesFor(actor,user=game.user){
 return cookingCatalog().filter(r=>r.enabled!==false&&visibleRecipe(r,user));
}
export const cookingReagentValue=reagentPrice;
export function unitsFor(item,config=cookingSettings()){
 const sources=Array.isArray(config.foodSources)?config.foodSources:[];
 const matched=sources.filter(s=>s.uuid&&(
   identity(item,s.uuid,null,s.name,[],true)||item.uuid===s.uuid||
   item.getFlag?.(MID,'foodSourceUuid')===s.uuid));
 // A single unit cannot simultaneously satisfy two mapped food types.
 return matched.length?Number(matched[0].units)||0:0;
}
function inventoryRows(actor,config){
 return [...actor.items].filter(i=>getQty(i)>0&&unitsFor(i,config)>0)
 .map(item=>({item,units:unitsFor(item,config),quantity:getQty(item)}));
}
export const cookingBuffItems=()=>folderItems('buffFolderId')
 .filter(item=>item.getFlag?.(MID,'cookingBuff')).map(item=>item);
function regRows(actor,map,herbs){
 const rows=findMatchedInventory(actor,map).map(x=>({item:x.item,quantity:x.quantity,key:x.key,weight:1}));
 for(const h of findHerbs(actor,map,herbs)){
  for(const k of h.herb.reagents||[])rows.push({item:h.item,quantity:h.quantity,key:k,weight:1});
 }
 return rows;
}
const weightFor=(key,required)=>{
 const t=key.split('_')[0],rt=required.split('_')[0],colour=key.split('_')[1],rc=required.split('_')[1];
 if(colour!==rc)return 0;
 const ranks={common:0,rare:1,exotic:2};return ranks[t]>=ranks[rt]?3**(ranks[t]-ranks[rt]):0;
};
export function planCooking(actor,recipe,batch,mappings,herbs,config=cookingSettings()){
 if(!Number.isSafeInteger(batch)||batch<1||batch>100)throw Error('Batch must be 1–100.');
 const capacity=Number(config.capacity??10),portions=recipe.portions*batch;
 if(capacity>0&&portions>capacity)throw Error('Cooking facility supports '+capacity+' planned portions.');
 const taken=new Map(),use=(item,qty)=>taken.set(item.id,(taken.get(item.id)||0)+qty);
 const remain=item=>getQty(item)-(taken.get(item.id)||0);
 let foodNeed=(recipe.foodUnits??recipe.portions)*batch,foodValue=0;
 for(const row of inventoryRows(actor,config)){
  if(foodNeed<=0)break;
  const max=Math.min(remain(row.item),Math.ceil(foodNeed/row.units));
  if(!max)continue;
  const count=Math.min(max,Math.ceil(foodNeed/row.units));
  if(count>0){use(row.item,count);foodNeed-=count*row.units;foodValue+=count*Number(row.item.system?.price?.value??0);}
 }
 if(foodNeed>0.0001)throw Error('Not enough mapped Food Supply units. Required: '+(recipe.foodUnits??recipe.portions)*batch+'.');
 const rows=regRows(actor,mappings,herbs),cost=Object.entries(recipe.cost||{}).sort((a,b)=>(PRICE[b[0].split('_')[0]]||0)-(PRICE[a[0].split('_')[0]]||0));
 let reagentValue=0;
 for(const [key,quantity] of cost){
  let needed=quantity*batch;
  for(const row of rows.filter(x=>weightFor(x.key,key)>0).sort((a,b)=>weightFor(a.key,key)-weightFor(b.key,key))){
   if(!needed)break;
   const weight=weightFor(row.key,key);
   const count=Math.min(remain(row.item),Math.ceil(needed/weight));
   if(count<1)continue;
   // A higher-tier reagent replaces up to 3/9 lower units. Overpayment is intentional.
   use(row.item,count);needed=Math.max(0,needed-count*weight);
   reagentValue+=count*Number(row.item.system?.price?.value ?? PRICE[row.key.split('_')[0]] ?? 0);
  }
  if(needed>0)throw Error('Missing '+needed+' equivalent units of '+key.replace('_',' ')+'.');
 }
 return {consume:[...taken].map(([id,quantity])=>({id,quantity})),portions,foodValue,reagentValue,
   totalValue:foodValue+reagentValue,preparationHours:recipe.hoursOverride??TIER_HOURS[recipe.tier],dc:recipe.dcOverride??TIER_DC[recipe.tier]};
}
export function cookingView(app){
 const actor=app.actor,config=cookingSettings(),all=cookingRecipesFor(actor),chosen=all.find(r=>r.id===app.cookingId)||all[0],batch=app.cookingBatch||1;
 app.cookingId=chosen?.id||'';
 let plan=null,problem='';
 if(chosen)try{plan=planCooking(actor,chosen,batch,app.services.mappings(),app.services.herbs,config);}catch(e){problem=e.message;}
 const options=all.map(r=>'<option value="'+escape(r.id)+'" '+(r.id===chosen?.id?'selected':'')+'>'+escape(r.name)+' · '+r.tier+'</option>').join('');
 const ready=[...actor.items].filter(it=>it.getFlag?.(MID,'cookingMeal')&&getQty(it)>0);
 const books=[...actor.items].filter(it=>it.getFlag?.(MID,'cookingRecipeId')&&getQty(it)>0);
 const mealList=ready.map(it=>'<div class="awb-mapping-card"><strong>'+escape(it.name)+'</strong><small>×'+getQty(it)+' · '+escape(it.getFlag(MID,'cookingMeal')?.effects||'')+'</small><button type="button" data-action="cooking-eat" data-cooking-item="'+escape(it.id)+'">Finish eating one portion</button></div>').join('');
 return '<section class="awb-panel"><div class="awb-panel-heading"><h2>Cook Meals</h2></div>'+
 '<p class="awb-muted">Wisdom (Cook’s Utensils). Preparation time is recorded, not advanced. One check per batch. Public and learned recipes only.</p>'+
 (all.length?'<label class="awb-field"><span>Known recipe</span><select data-cooking-recipe>'+options+'</select></label>'+
 '<label class="awb-field"><span>Batches</span><input type="number" min="1" max="100" data-cooking-batch value="'+batch+'"></label>'+
 '<p><strong>'+escape(chosen.name)+'</strong> · '+chosen.tier+' · '+plan?.dc+' DC · '+TIER_HOURS[chosen.tier]+'h · '+chosen.portions+' portions per recipe</p>'+
 '<p><strong>Food units:</strong> '+chosen.foodUnits*batch+'</p>'+
 '<p><strong>Reagents:</strong> '+escape(Object.entries(chosen.cost).map(([k,v])=>v*batch+' × '+k.replace('_',' ')).join(' · ')||'None')+'</p>'+
 '<p><strong>Benefits per portion:</strong> '+escape(chosen.effects)+'</p>'+
 (plan?'<p>Available materials valued at '+plan.totalValue.toFixed(2)+' gp total. One cooking check; exceptional success makes +50% portions rounded down.</p>':
 '<p class="awb-alert awb-alert-warn">'+escape(problem)+'</p>')+
 '<div class="awb-bottom"><button class="awb-primary" type="button" data-action="cooking-cook" '+(!plan?'disabled':'')+'>Cook meal</button></div>':
 '<p>No enabled public or learned recipes. Ask the GM to grant recipe knowledge.</p>')+
 '<h3>Recipe Items</h3><div class="awb-mapping-list">'+(books.map(it=>'<div class="awb-mapping-card"><strong>'+escape(it.name)+'</strong><button type="button" data-action="cooking-learn-item" data-cooking-item="'+escape(it.id)+'">Learn Recipe (GM approval)</button></div>').join('')||'<p>No recipe books or scrolls carried.</p>')+'</div>'+
 '<h3>Prepared meals</h3><div class="awb-mapping-list">'+(mealList||'<p>No prepared Cooking Items in this inventory.</p>')+'</div></section>';
}
export function cookingInput(app,event){
 if(event.target.matches?.('[data-cooking-recipe]')){app.cookingId=event.target.value;void app.render();return true;}
 if(event.target.matches?.('[data-cooking-batch]')){app.cookingBatch=Math.max(1,Math.min(100,Math.floor(Number(event.target.value)||1)));return true;}
 return false;
}
export async function cookingAction(app,action,target){
 if(action==='cooking-cook'){
  const recipe=cookingCatalog().find(r=>r.id===app.cookingId),batch=app.cookingBatch||1;
  if(!recipe)throw Error('Select a known recipe.');
  const okay=await foundry.applications.api.DialogV2.confirm({window:{title:'Confirm Cooking'},
   content:'<p>Prepare '+escape(recipe.name)+' × '+batch+' batches? '+TIER_HOURS[recipe.tier]+' hours of active cooking. The GM tracks elapsed time.</p>',
   yes:{label:'Roll & Cook'},no:{label:'Cancel'},rejectClose:false});
  if(okay)app.notice={text:await app.services.submit({mode:'cookingCook',actorId:app.actor.id,recipeId:recipe.id,batch}),kind:'good'};
 }
 if(action==='cooking-learn-item')app.notice={text:await app.services.submit({mode:'cookingLearnItem',actorId:app.actor.id,itemId:target.dataset.cookingItem}),kind:'good'};
 if(action==='cooking-eat')app.notice={text:await app.services.submit({mode:'cookingEat',actorId:app.actor.id,itemId:target.dataset.cookingItem}),kind:'good'};
}
async function spend(actor,consumed){
 const before=consumed.map(x=>({id:x.id,qty:getQty(actor.items.get(x.id))}));
 for(const x of consumed)if(!actor.items.get(x.id)||getQty(actor.items.get(x.id))<x.quantity)throw Error('Ingredient quantities changed; retry.');
 await actor.updateEmbeddedDocuments('Item',consumed.map(x=>({_id:x.id,'system.quantity':getQty(actor.items.get(x.id))-x.quantity})));
 return async()=>actor.updateEmbeddedDocuments('Item',before.map(x=>({_id:x.id,'system.quantity':x.qty})));
}
function mealItem(recipe,qty,value,quality){
 const each=Math.round(value/Math.max(1,qty)*100)/100;
 const foodOnly=!Object.keys(recipe.cost).length;
 return {name:recipe.name+(quality==='mundane'?' (Ordinary)':''),type:'consumable',img:'icons/consumables/food/bowl-stew-brown.webp',
  system:{quantity:qty,price:{value:each,denomination:'gp'},description:{value:'<p>'+escape(recipe.culture)+' · '+recipe.tier+'</p><p>'+escape(quality==='mundane'?'Edible ordinary food, no magical effects.':recipe.effects)+'</p><p>Eating time: '+TIER_EAT[recipe.tier]/60+' minutes.</p>'}},
  flags:{[MID]:{cookingMeal:{recipeId:recipe.id,tier:recipe.tier,effects:recipe.effects,
   duration:TIER_DURATION[recipe.tier],eatTime:TIER_EAT[recipe.tier],mundane:quality==='mundane',foodOnly}}}};
}
const toolEligible=actor=>{
 const carried=[...actor.items].some(item=>item.type==='tool'&&/cook.?s?.?utensils/i.test(item.name)&&getQty(item)>0);
 const raw=actor.system?.tools?.cook??{},p=raw.prof?.multiplier??raw.prof?.value??raw.value??raw.proficiency??0;
 return {carried,proficient:Number(p)>=1||raw.prof?.hasProficiency===true};
};
export async function performCookingAction(actor,p,mappings,herbs,senderId){
 if(p.mode==='cookingLearnItem'){
  const book=actor.items.get(String(p.itemId||''));
  const recipeId=book?.getFlag?.(MID,'cookingRecipeId');
  if(!book||getQty(book)<1||!recipeId||!cookingCatalog().some(r=>r.id===recipeId))throw Error('A valid carried Recipe Item is required.');
  const known=cookingKnown(actor);known.add(recipeId);
  await actor.setFlag(MID,'cookingKnown',[...known]);
  return 'Learned '+cookingCatalog().find(r=>r.id===recipeId).name+'. The book is retained.';
 }
 if(p.mode==='cookingEat'){
  const item=actor.items.get(String(p.itemId||'')),meal=item?.getFlag?.(MID,'cookingMeal');
  if(!meal||getQty(item)<1)throw Error('No edible Cooking portion found.');
  await actor.updateEmbeddedDocuments('Item',[{_id:item.id,'system.quantity':getQty(item)-1}]);
  if(!meal.mundane){
   const old=actor.effects.filter(e=>e.getFlag?.(MID,'cookingActive'));
   if(old.length)await actor.deleteEmbeddedDocuments('ActiveEffect',old.map(e=>e.id));
   const text=meal.effects||'',hp=actor.system?.attributes?.hp||{},heal=Number(text.match(/Regain (\d+)d(\d+) HP/i)?.[1]||0);
   if(heal){const sides=Number(text.match(/Regain (\d+)d(\d+) HP/i)[2]),r=await new Roll(heal+'d'+sides).evaluate();await r.toMessage({speaker:ChatMessage.getSpeaker({actor}),flavor:'Cooking · healing'});await actor.update({'system.attributes.hp.value':Math.min(Number(hp.max)||0,Number(hp.value)+r.total)});}
   const thp=Number(text.match(/\+(\d+) temporary HP/i)?.[1]||0);
   if(thp)await actor.update({'system.attributes.hp.temp':Math.max(Number(hp.temp)||0,thp)});
   await actor.createEmbeddedDocuments('ActiveEffect',[{name:'Meal: '+item.name,img:item.img,origin:item.uuid,disabled:false,
     duration:{seconds:meal.duration,startTime:game.time.worldTime},flags:{[MID]:{cookingActive:true,description:text}},
     changes:[]}]);
  }
  await ChatMessage.create({speaker:ChatMessage.getSpeaker({actor}),content:'<p><strong>Cooking meal:</strong> '+escape(item.name)+'. Eating takes '+meal.eatTime/60+' minutes; GM tracks the passage of time. '+(meal.mundane?'Ordinary food.':'Benefits: '+escape(meal.effects))+'</p>'});
  return 'Meal consumed. The ongoing effect record is applied; benefits other than direct healing and temporary HP require GM adjudication in this first pass.';
 }
 if(!cookingEnabled())throw Error('Cooking is disabled in GM Setup.');
 const recipe=cookingCatalog().find(r=>r.id===p.recipeId),batch=Number(p.batch);
 if(!recipe||recipe.enabled===false||!(recipe.public||cookingKnown(actor).has(recipe.id)))throw Error('Recipe unavailable or not learned.');
 const q=toolEligible(actor);if(!q.carried||!q.proficient)throw Error('Carried Cook’s Utensils and proficiency required.');
 const plan=planCooking(actor,recipe,batch,mappings,herbs);
 if(typeof actor.rollToolCheck!=='function')throw Error('Native dnd5e tool check unavailable.');
 const result=await actor.rollToolCheck({tool:'cook',ability:'wis',target:plan.dc},{configure:false},{create:true,data:{flavor:'Cooking · Wisdom (Cook’s Utensils) · DC '+plan.dc}});
 const roll=Array.isArray(result)?result[0]:result?.rolls?.[0]||result;
 if(!Number.isFinite(Number(roll?.total)))throw Error('Cooking check cancelled.');
 const margin=Number(roll.total)-plan.dc;
 const quality=margin<=-5?'ruined':margin<0?'mundane':'success';
 const qty=quality==='ruined'?0:plan.portions+(margin>=10?Math.floor(plan.portions*.5):0);
 const undo=await spend(actor,plan.consume);
 try{if(qty)await actor.createEmbeddedDocuments('Item',[mealItem(recipe,qty,plan.totalValue,quality)]);}
 catch(e){await undo();throw e;}
 await ChatMessage.create({speaker:ChatMessage.getSpeaker({actor}),content:'<p><strong>Cooking:</strong> '+escape(recipe.name)+' · DC '+plan.dc+' · result '+roll.total+' · '+quality+' · '+qty+' portions. Preparation '+plan.preparationHours+' hours.</p>'});
 return recipe.name+': '+qty+' portions ('+quality+').';
}
export async function cookingLearn(actor,recipeId,grant){
 if(!game.user.isGM)throw Error('Only GM may teach recipes.');
 if(!cookingCatalog().some(r=>r.id===recipeId))throw Error('Unknown recipe.');
 const known=cookingKnown(actor);if(grant)known.add(recipeId);else known.delete(recipeId);
 await actor.setFlag(MID,'cookingKnown',[...known]);return [...known];
}
export async function cookingSeed(){
 if(!game.user.isGM||cookingCatalog().length)return;
 const source=await fetch('modules/'+MID+'/data/cooking-recipes.json');
 if(!source.ok)throw Error('Cooking seed recipes could not load: '+source.status);
 const data=await source.json();
 if(!Array.isArray(data.recipes)||data.recipes.length!==54)throw Error('Expected 54 Cooking seed recipes.');
 await game.settings.set(MID,'cookingRecipes',data.recipes);
}

export function cookingSetupView(app){
 if(!game.user?.isGM)return '<p>GM only.</p>';
 const config=cookingSettings(),known=cookingCatalog(),actors=game.actors.contents.filter(a=>a.type==='character');
 const selected=known.find(r=>r.id===app.cookingEditId)||known[0];
 app.cookingEditId=selected?.id||'';
 const field=(name,value)=>'<label class="awb-field"><span>'+escape(name)+'</span><input type="text" data-cooking-edit="'+escape(name)+'" value="'+escape(value)+'"></label>';
 const actorOpts=actors.map(a=>'<option value="'+escape(a.id)+'">'+escape(a.name)+'</option>').join('');
 const recipeOpts=known.map(r=>'<option value="'+escape(r.id)+'" '+(selected?.id===r.id?'selected':'')+'>'+escape(r.culture+' — '+r.name)+'</option>').join('');
 return '<section class="awb-panel"><h2>Cooking Rules & Recipes</h2>'+
 '<p class="awb-muted">World-wide Cooking On switch is in General. Disabling Cooking hides its tab, retaining all recipes and knowledge.</p>'+
 '<p>Common DC 10 · Rare DC 15 · Exotic DC 20. Preparation 30min / 2h / 8h, eating 1min / 10min / 1h.</p>'+
 '<label class="awb-field"><span>Facility capacity (planned portions)</span><input type="number" data-cooking-capacity min="1" max="1000" value="'+escape(config.capacity??10)+'"></label>'+
 '<label class="awb-field"><span>Food Supply mapping (JSON: Item UUID or name → Food units per Item)</span><textarea data-cooking-food rows="5">'+escape(JSON.stringify(config.foodSources||{},null,2))+'</textarea></label>'+
 '<button type="button" data-action="gm-cooking-save-config" class="awb-primary">Save Cooking Rules & Food Sources</button>'+
 '<h3>Cooking Recipe Builder · first pass</h3><p class="awb-muted">Select a recipe and edit its reagent JSON and benefits. Reagent keys: common/rare/exotic_curative/poisonous/reactive. The GM determines automation suitability.</p>'+
 '<label class="awb-field"><span>Recipe</span><select data-cooking-edit-id>'+recipeOpts+'</select></label>'+
 (selected?field('name',selected.name)+field('culture',selected.culture)+
 '<div class="awb-choice-grid"><label>Tier <select data-cooking-field="tier">'+['common','rare','exotic'].map(t=>'<option value="'+t+'" '+(selected.tier===t?'selected':'')+'>'+t+'</option>').join('')+'</select></label>'+
 '<label>Portions <input type="number" data-cooking-field="portions" min="1" max="100" value="'+selected.portions+'"></label>'+
 '<label>Food units <input type="number" data-cooking-field="foodUnits" min="0" max="100" value="'+selected.foodUnits+'"></label></div>'+
 '<label class="awb-field"><span>Reagents (JSON)</span><textarea data-cooking-field="cost" rows="4">'+escape(JSON.stringify(selected.cost,null,2))+'</textarea></label>'+
 '<label class="awb-field"><span>Effect wording</span><textarea data-cooking-field="effects" rows="3">'+escape(selected.effects)+'</textarea></label>'+
 '<label><input type="checkbox" data-cooking-field="enabled" '+(selected.enabled?'checked':'')+'> Enabled</label> '+
 '<label><input type="checkbox" data-cooking-field="public" '+(selected.public?'checked':'')+'> Public starting recipe</label>'+
 '<div class="awb-bottom"><button type="button" data-action="gm-cooking-save-recipe" class="awb-primary">Save Recipe</button></div>':'No recipes loaded.')+
 '<h3>Actor Recipe Knowledge</h3>'+
 '<label class="awb-field"><span>Actor</span><select data-cooking-actor>'+actorOpts+'</select></label>'+
 '<label class="awb-field"><span>Recipe</span><select data-cooking-learn-id>'+known.filter(r=>!r.public).map(r=>'<option value="'+escape(r.id)+'">'+escape(r.name)+' · '+escape(r.culture)+'</option>').join('')+'</select></label>'+
 '<button type="button" data-action="gm-cooking-grant">Teach Recipe</button> <button type="button" data-action="gm-cooking-revoke">Revoke Recipe</button> <button type="button" data-action="gm-cooking-make-book">Create Recipe Item</button>'+
 '</section>';
}
export function cookingSetupInput(app,event){
 const el=event.target;
 if(el.matches?.('[data-cooking-edit-id]')){app.cookingEditId=el.value;void app.render();return true;}
 return false;
}
export async function cookingSetupAction(app,action){
 if(!game.user.isGM)throw Error('GM only.');
 const root=app.element;
 if(action==='gm-cooking-save-config'){
  const capacity=Number(root.querySelector('[data-cooking-capacity]')?.value),sources=JSON.parse(root.querySelector('[data-cooking-food]')?.value||'{}');
  if(!Number.isSafeInteger(capacity)||capacity<1||capacity>1000||!sources||Array.isArray(sources)||typeof sources!=='object')throw Error('Invalid cooking capacity or food source JSON.');
  for(const value of Object.values(sources))if(!Number.isFinite(Number(value))||Number(value)<=0)throw Error('Food units must be positive.');
  await game.settings.set(MID,'cookingConfig',{capacity,foodSources:sources});return;
 }
 if(action==='gm-cooking-save-recipe'){
  const current=cookingCatalog().find(r=>r.id===app.cookingEditId);if(!current)throw Error('Select recipe.');
  const fields=Object.fromEntries([...root.querySelectorAll('[data-cooking-field]')].map(el=>[el.dataset.cookingField,el.type==='checkbox'?el.checked:el.value]));
  const cost=JSON.parse(fields.cost||'{}');
  if(!cost||Array.isArray(cost)||typeof cost!=='object')throw Error('Invalid reagent JSON.');
  for(const [k,q] of Object.entries(cost))if(!/^(common|rare|exotic)_(curative|reactive|poisonous)$/.test(k)||!Number.isSafeInteger(Number(q))||Number(q)<1||Number(q)>1000)throw Error('Invalid reagent '+k);
  const tier=fields.tier,portions=Number(fields.portions),foodUnits=Number(fields.foodUnits);
  if(!TIER_DC[tier]||!Number.isSafeInteger(portions)||portions<1||!Number.isSafeInteger(foodUnits)||foodUnits<0)throw Error('Invalid tier or portions.');
  const revised={...current,tier,portions,foodUnits,cost,effects:fields.effects,enabled:fields.enabled,public:fields.public,
     name:root.querySelector('[data-cooking-edit="name"]')?.value.trim()||current.name,culture:root.querySelector('[data-cooking-edit="culture"]')?.value.trim()||current.culture};
  await game.settings.set(MID,'cookingRecipes',cookingCatalog().map(r=>r.id===current.id?revised:r));return;
 }
 if(action==='gm-cooking-make-book'){
  const recipeId=root.querySelector('[data-cooking-learn-id]')?.value,r=cookingCatalog().find(x=>x.id===recipeId);
  if(!r)throw Error('Select recipe.');
  await Item.create({name:'Recipe: '+r.name,type:'loot',img:'icons/sundries/books/book-red-exclamation.webp',system:{quantity:1,description:{value:'<p>A written recipe for '+escape(r.name)+'. Use Learn Recipe in the Cooking tab.</p>'}},flags:{[MID]:{cookingRecipeId:recipeId}}});
  return;
 }
 if(['gm-cooking-grant','gm-cooking-revoke'].includes(action)){
  const actor=game.actors.get(root.querySelector('[data-cooking-actor]')?.value),id=root.querySelector('[data-cooking-learn-id]')?.value;
  if(!actor||!id)throw Error('Select actor and a nonpublic recipe.');
  await cookingLearn(actor,id,action==='gm-cooking-grant');return;
 }
}
