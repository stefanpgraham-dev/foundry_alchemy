// Cooking subsystem — initial Foundry v14 pass. Recipes are imported from data/cooking-recipes.json.
// Everything that moves inventory, teaches knowledge or applies meal effects runs on the GM.
import {findMatchedInventory,findHerbs,getQty,identity,normal} from './inventory.mjs';
import {rollBuffs,normalizeBuff,eligibleBuffs,reagentPrice,RECIPE_PORTIONS,MEAL_TIERS,validateBuffCatalog} from './cooking-generator.mjs';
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

export function planCustomCooking(actor,tier,selections,mappings,herbs,config=cookingSettings()){
 if(!TIER_DC[tier])throw Error('Select Common, Rare or Exotic.');
 const portions=RECIPE_PORTIONS[tier],foodPlan=planCooking(actor,{tier,portions,foodUnits:portions,cost:{}},1,mappings,herbs,config);
 const rows=regRows(actor,mappings,herbs);
 const reserved=new Map(foodPlan.consume.map(x=>[x.id,x.quantity]));
 const cost={},consume=[...foodPlan.consume],merged=new Map(consume.map(x=>[x.id,x.quantity]));
 for(const raw of selections||[]){
  const id=String(raw.id||''),key=String(raw.key||''),quantity=Number(raw.quantity);
  if(!Number.isSafeInteger(quantity)||quantity<1||quantity>1000||!/^(common|rare|exotic)_(curative|poisonous|reactive)$/.test(key))throw Error('Invalid custom Cooking reagent.');
  const row=rows.find(r=>r.item.id===id&&r.key===key);
  if(!row)throw Error('This reagent Item is not mapped to '+key+'.');
  const count=(merged.get(id)||0)+quantity;
  if(getQty(row.item)<count)throw Error('Insufficient '+row.item.name+'. Food and reagent cannot use the same unit.');
  merged.set(id,count);cost[key]=(cost[key]||0)+quantity;
 }
 const reagentValue=[...merged].reduce((sum,[id,q])=>{
  const initial=reserved.get(id)||0,count=q-initial;
  if(count<1)return sum;
  const row=rows.find(r=>r.item.id===id);
  const value=Number(row.item.system?.price?.value);
  return sum+count*(Number.isFinite(value)&&value>0?value:PRICE[row.key.split('_')[0]]);
 },0);
 for(const [id,quantity] of merged)if(!reserved.has(id))consume.push({id,quantity});
 else consume.find(x=>x.id===id).quantity=quantity;
 return {...foodPlan,consume,cost,portions,reagentValue,totalValue:foodPlan.foodValue+reagentValue,
   budget:reagentPrice(cost)/15};
}
function selectionRows(app){
 return regRows(app.actor,app.services.mappings(),app.services.herbs)
 .filter(r=>getQty(r.item)>0);
}
const selectedInputs=app=>selectionRows(app).filter(r=>(app.cookingCustomSelections?.[r.item.id]?.quantity||0)>0)
 .map(r=>({id:r.item.id,key:app.cookingCustomSelections[r.item.id].key||r.key,quantity:Number(app.cookingCustomSelections[r.item.id].quantity)}));
export function cookingView(app){
 const actor=app.actor,config=cookingSettings(),list=cookingRecipesFor(actor),chosenId=app.cookingChoice||list[0]?.id||'custom:common';
 app.cookingChoice=chosenId;
 const custom=chosenId.startsWith('custom:'),tier=custom?chosenId.slice(7):list.find(x=>x.id===chosenId)?.tier||'common';
 const recipe=custom?null:list.find(x=>x.id===chosenId);
 const batch=Number(app.cookingBatch)||1,images=x=>worldItemFromUuid(x?.outputUuid)?.img||'icons/consumables/food/bowl-stew-brown.webp';
 const searchable=String(app.cookingSearch||'').toLowerCase();
 const customCards=MEAL_TIERS.map(t=>({id:'custom:'+t,name:'Experimental '+t[0].toUpperCase()+t.slice(1)+' Meal',tier:t,custom:true}));
 const cards=[...customCards,...list].filter(r=>(r.name+' '+(r.culture||'')).toLowerCase().includes(searchable)).map(r=>{
  const isCustom=Boolean(r.custom),chosen=r.id===chosenId;
  const image=isCustom?'icons/skills/trades/cooking-pot-meal-orange.webp':images(r);
  return '<button class="awb-recipe-card '+(chosen?'selected':'')+'" type="button" data-cooking-choice="'+escape(r.id)+'"'+
  ' data-item-uuid="'+escape(r.outputUuid||'')+'"><img class="awb-art" src="'+escape(image)+'" alt="">'+
  '<span class="awb-recipe-content"><strong>'+escape(r.name)+'</strong><small>'+escape(r.culture||'Procedural cooking')+' · '+escape(r.tier)+'</small></span></button>';
 }).join('');
 let plan=null,problem='';
 if(recipe)try{plan=planCooking(actor,recipe,batch,app.services.mappings(),app.services.herbs,config);}catch(e){problem=e.message;}
 if(custom)try{plan=planCustomCooking(actor,tier,selectedInputs(app),app.services.mappings(),app.services.herbs,config);
   if(!Object.keys(plan.cost).length)throw Error('Add reagents to generate magical buffs. Food-only meals grant +1 temporary HP.');
   if(!eligibleBuffs(cookingBuffItems(),tier,plan.cost).length)throw Error('No eligible Cooking Buffs in the configured Buff folder. Ask the GM to populate buffs.');
 }catch(e){problem=e.message;plan=null;}
 const amount=custom?RECIPE_PORTIONS[tier]:recipe?.portions||0;
 const tool=toolEligible(actor),qual=tool.carried&&tool.proficient;
 const ready=[...actor.items].filter(it=>it.getFlag?.(MID,'cookingMeal')&&getQty(it)>0);
 const stackOptions=selectionRows(app).map(r=>{
  const choice=app.cookingCustomSelections?.[r.item.id]||{},qty=Number(choice.quantity)||0;
  const possible=selectionRows(app).filter(x=>x.item.id===r.item.id).map(x=>x.key);
  const seen=app._cookingSeen||(app._cookingSeen=new Set());
  if(seen.has(r.item.id))return '';seen.add(r.item.id);
  const pick=possible.map(k=>'<option value="'+k+'" '+((choice.key||r.key)===k?'selected':'')+'>'+escape(k.replace('_',' '))+'</option>').join('');
  return '<div class="awb-mapping-card" data-item-uuid="'+escape(r.item.uuid)+'"><strong>'+escape(r.item.name)+'</strong><small>×'+getQty(r.item)+'</small>'+
   '<select data-cooking-key="'+escape(r.item.id)+'">'+pick+'</select>'+
   '<input type="number" min="0" max="'+getQty(r.item)+'" step="1" data-cooking-qty="'+escape(r.item.id)+'" value="'+qty+'"></div>';
 }).join('');app._cookingSeen=null;
 const ingredientSummary=plan?'<div class="awb-summary">'+
   '<div class="awb-summary-row"><span>Consumed</span><strong>'+escape(plan.consume.map(x=>actor.items.get(x.id)?.name+' ×'+x.quantity).join(', '))+'</strong></div>'+
   '<div class="awb-summary-row"><span>Actual ingredient value</span><strong>'+plan.totalValue.toFixed(2)+' gp</strong></div></div>':
   '<p class="awb-alert awb-alert-warn">'+escape(problem||'Insufficient ingredients')+'</p>';
 const selectedImage=custom?'icons/skills/trades/cooking-pot-meal-orange.webp':images(recipe);
 const detail=custom?'<div class="awb-detail-head"><img class="awb-art awb-featured" src="'+escape(selectedImage)+'"><div><p class="awb-eyebrow">Experimental '+escape(tier)+'</p><h2>Custom Meal</h2>'+
  '<div class="awb-pills"><span class="awb-tag">DC '+TIER_DC[tier]+'</span><span class="awb-tag">'+TIER_HOURS[tier]+' hours</span><span class="awb-tag">'+amount+' portions</span></div></div></div>'+
  '<p class="awb-muted">Ingredients control the eligible buffs; results are rolled and final. No callbacks, rerolls or effect selection.</p>'+
  '<label class="awb-field"><span>Optional meal name</span><input data-cooking-name maxlength="100" value="'+escape(app.cookingName||'')+'" placeholder="Generated name if blank"></label>'+
  '<label class="awb-field"><span>Optional flavour description</span><textarea data-cooking-description rows="2">'+escape(app.cookingDescription||'')+'</textarea></label>'+
  '<h3>Choose exact reagents</h3><div class="awb-ingredient-picks awb-mapping-list">'+(stackOptions||'<p>No mapped reagents carried.</p>')+'</div>'+
  '<div class="awb-material-list">'+Object.entries(plan?.cost||{}).map(([k,q])=>'<span class="awb-material">'+escape(k)+' ×'+q+'</span>').join('')+'</div>'+
  '<p class="awb-muted">Food Supplies: '+amount+' units. The module rolls from the configured Buff Items after the cooking check.</p>':
  '<div class="awb-detail-head"><img class="awb-art awb-featured" data-item-uuid="'+escape(recipe?.outputUuid||'')+'" src="'+escape(selectedImage)+'"><div><p class="awb-eyebrow">'+escape(tier)+' formula</p><h2>'+escape(recipe?.name||'')+'</h2>'+
   '<div class="awb-pills"><span class="awb-tag">DC '+(recipe?.dcOverride??TIER_DC[tier])+'</span><span class="awb-tag">'+(recipe?.hoursOverride??TIER_HOURS[tier])+' hours</span><span class="awb-tag">'+amount+' portions per batch</span></div></div></div>'+
  '<p>'+escape(recipe?.effects||'')+'</p><h3>Ingredients per recipe</h3><div class="awb-material-list">'+
  Object.entries(recipe?.cost||{}).map(([k,q])=>'<span class="awb-material">'+escape(k.replace('_',' '))+' ×'+q+'</span>').join('')+
  '</div><p>Food Supplies: '+(recipe?.foodUnits??amount)+' units per recipe.</p>';
 return '<div class="awb-brew-layout"><section class="awb-panel awb-browser"><div class="awb-panel-heading"><h2>Cooking recipes</h2><span class="awb-tag">'+list.length+' visible</span></div>'+
 '<label class="awb-search-wrap"><i class="fas fa-search"></i><input data-cooking-search placeholder="Search recipes…" value="'+escape(app.cookingSearch||'')+'"></label>'+
 '<div class="awb-recipe-list">'+cards+'</div></section>'+
 '<section class="awb-panel awb-detail">'+detail+
 (!custom?'<div class="awb-batch-control"><div><strong>Batch size</strong><small>One check for the whole batch</small></div><div class="awb-stepper">'+
 '<button type="button" data-action="cooking-batch-minus">−</button><output>'+batch+'</output><button type="button" data-action="cooking-batch-plus">+</button></div></div>':'')+
 '<h3>Ingredient allocation</h3>'+ingredientSummary+
 (!qual?'<p class="awb-alert awb-alert-warn">Carried Cook’s Utensils and proficiency required.</p>':'')+
 '<div class="awb-bottom"><small>The GM records preparation time. Food is consumed on rolling.</small>'+
 '<button type="button" class="awb-primary" data-action="'+(custom?'cooking-custom':'cooking-cook')+'" '+(!plan||!qual?'disabled':'')+'>'+
 '<i class="fas fa-utensils"></i> '+(custom?'Experiment with ingredients':'Cook '+amount*batch+' portions')+'</button></div>'+
 '<h3>Prepared meals</h3><div class="awb-mapping-list">'+(ready.map(it=>'<div class="awb-mapping-card" data-item-uuid="'+escape(it.uuid)+'"><strong>'+escape(it.name)+'</strong><small>×'+getQty(it)+'</small>'+
 '<button type="button" data-action="cooking-eat" data-cooking-item="'+escape(it.id)+'">Eat Portion</button></div>').join('')||'<p>No meals prepared.</p>')+'</div>'+
 '</section></div>';
}
export function cookingInput(app,event){
 const el=event.target;
 if(el.matches?.('[data-cooking-choice]')){app.cookingChoice=el.dataset.cookingChoice;app.cookingBatch=1;void app.render();return true;}
 if(el.matches?.('[data-cooking-search]')){app.cookingSearch=el.value;void app.render();return true;}
 if(el.matches?.('[data-cooking-name]')){app.cookingName=el.value;return true;}
 if(el.matches?.('[data-cooking-description]')){app.cookingDescription=el.value;return true;}
 if(el.matches?.('[data-cooking-qty]')){
  const id=el.dataset.cookingQty;app.cookingCustomSelections??={};
  app.cookingCustomSelections[id]??={};
  app.cookingCustomSelections[id].quantity=Math.max(0,Math.floor(Number(el.value)||0));return true;
 }
 if(el.matches?.('[data-cooking-key]')){
  const id=el.dataset.cookingKey;app.cookingCustomSelections??={};
  app.cookingCustomSelections[id]??={};
  app.cookingCustomSelections[id].key=el.value;void app.render();return true;
 }
 return false;
}
export async function cookingAction(app,action,target){
 if(action==='cooking-batch-plus'||action==='cooking-batch-minus'){
  app.cookingBatch=Math.max(1,Math.min(100,(app.cookingBatch||1)+(action.endsWith('plus')?1:-1)));return;
 }
 if(action==='cooking-cook'||action==='cooking-custom'){
  const custom=action==='cooking-custom',recipe=cookingCatalog().find(r=>r.id===app.cookingChoice);
  if(!custom&&!recipe)throw Error('Choose a visible recipe.');
  const tier=custom?app.cookingChoice.slice(7):recipe.tier;
  const batch=custom?1:app.cookingBatch||1;
  const confirm=await foundry.applications.api.DialogV2.confirm({
   window:{title:'Confirm Cooking'},content:'<p>Spend ingredients and make a Wisdom (Cook’s Utensils) DC '+TIER_DC[tier]+' check? '+TIER_HOURS[tier]+' hours of cooking; the GM tracks elapsed time.</p>',
   yes:{label:'Roll & Cook'},no:{label:'Cancel'},rejectClose:false});
  if(!confirm)return;
  const data=custom?{mode:'cookingCustom',tier,selected:selectedInputs(app),
      name:app.cookingName||'',description:app.cookingDescription||''}:
      {mode:'cookingCook',recipeId:recipe.id,batch};
  app.notice={text:await app.services.submit({...data,actorId:app.actor.id}),kind:'good'};
  if(custom){app.cookingCustomSelections={};app.cookingName='';app.cookingDescription='';}
 }
 if(action==='cooking-eat')app.notice={text:await app.services.submit({mode:'cookingEat',actorId:app.actor.id,itemId:target.dataset.cookingItem}),kind:'good'};
}
async function spend(actor,consumed){
 const before=consumed.map(x=>({id:x.id,qty:getQty(actor.items.get(x.id))}));
 for(const x of consumed)if(!actor.items.get(x.id)||getQty(actor.items.get(x.id))<x.quantity)throw Error('Ingredient quantities changed; retry.');
 await actor.updateEmbeddedDocuments('Item',consumed.map(x=>({_id:x.id,'system.quantity':getQty(actor.items.get(x.id))-x.quantity})));
 return async()=>actor.updateEmbeddedDocuments('Item',before.map(x=>({_id:x.id,'system.quantity':x.qty})));
}

function mealItem(recipe,qty,value,quality,source=null){
 const each=Math.round(value/Math.max(1,qty)*100)/100;
 const data=source?.toObject?.()||{name:recipe.name,type:'consumable',img:'icons/consumables/food/bowl-stew-brown.webp',system:{description:{value:''}},effects:[]};
 delete data._id;delete data.folder;delete data.ownership;delete data.sort;
 data.name=recipe.name+(quality==='mundane'?' (Ordinary)':'');
 data.system??={};data.system.quantity=qty;
 data.system.price={value:each,denomination:'gp'};
 if(quality==='mundane')data.effects=[]; // No magical automation on a failed check.
 data.flags??={};data.flags[MID]??={};
 delete data.flags[MID].cookingRecipe;
 data.flags[MID].cookingMeal={recipeId:recipe.id,tier:recipe.tier,effects:recipe.effects,
  duration:TIER_DURATION[recipe.tier],eatTime:TIER_EAT[recipe.tier],mundane:quality==='mundane'};
 const old=data.system.description?.value||'';
 data.system.description={value:old+'<p><b>Cooking result:</b> '+escape(quality==='mundane'?'Ordinary edible food without magical effects.':recipe.effects)+'</p>'+
 '<p>Eating time: '+TIER_EAT[recipe.tier]/60+' minutes.</p>'};
 return data;
}
const toolEligible=actor=>{
 const carried=[...actor.items].some(item=>item.type==='tool'&&/cook.?s?.?utensils/i.test(item.name)&&getQty(item)>0);
 const raw=actor.system?.tools?.cook??{},p=raw.prof?.multiplier??raw.prof?.value??raw.value??raw.proficiency??0;
 return {carried,proficient:Number(p)>=1||raw.prof?.hasProficiency===true};
};

export async function performCookingAction(actor,p,mappings,herbs,senderId){
 if(p.mode==='cookingEat'){
  const item=actor.items.get(String(p.itemId||'')),meal=item?.getFlag?.(MID,'cookingMeal');
  if(!meal||getQty(item)<1)throw Error('No edible Cooking portion found.');
  await actor.updateEmbeddedDocuments('Item',[{_id:item.id,'system.quantity':getQty(item)-1}]);
  if(!meal.mundane){
   const old=actor.effects.filter(e=>e.getFlag?.(MID,'cookingActive'));
   if(old.length)await actor.deleteEmbeddedDocuments('ActiveEffect',old.map(e=>e.id));
   const effectText=meal.effects||'',hp=actor.system?.attributes?.hp||{},match=effectText.match(/Regain (\d+)d(\d+) HP/i);
   if(match){const r=await new Roll(match[1]+'d'+match[2]).evaluate();await r.toMessage({speaker:ChatMessage.getSpeaker({actor}),flavor:'Cooking · healing'});await actor.update({'system.attributes.hp.value':Math.min(Number(hp.max)||0,Number(hp.value)+r.total)});}
   const thp=Number(effectText.match(/\+(\d+) temporary HP/i)?.[1]||0);
   if(thp)await actor.update({'system.attributes.hp.temp':Math.max(Number(hp.temp)||0,thp)});
   // Preserves configured DAE/MIDI Active Effect changes from the original mapped Item.
   const configured=[...(item.effects||[])].map(e=>{
    const data=e.toObject?e.toObject():structuredClone(e);
    delete data._id;data.origin=item.uuid;data.disabled=false;
    data.duration={seconds:meal.duration,startTime:game.time.worldTime};
    data.flags??={};data.flags[MID]={...(data.flags[MID]||{}),cookingActive:true};
    return data;
   });
   if(!configured.length)configured.push({name:'Meal: '+item.name,img:item.img,origin:item.uuid,
    duration:{seconds:meal.duration,startTime:game.time.worldTime},changes:[],
    flags:{[MID]:{cookingActive:true,description:effectText}}});
   await actor.createEmbeddedDocuments('ActiveEffect',configured);
  }
  await ChatMessage.create({speaker:ChatMessage.getSpeaker({actor}),content:'<p><strong>Cooking meal:</strong> '+escape(item.name)+'. Eating requires '+meal.eatTime/60+' minutes; GM advances time. '+(meal.mundane?'Ordinary food.':'Benefits: '+escape(meal.effects))+'</p>'});
  return 'Meal consumed. Configured Item effects applied; text-only effects require GM adjudication.';
 }
 if(!cookingEnabled())throw Error('Cooking is disabled in GM Setup.');
 const custom=p.mode==='cookingCustom',tier=custom?String(p.tier):null,batch=custom?1:Number(p.batch);
 const recipe=custom?null:cookingCatalog().find(r=>r.id===p.recipeId);
 if(!custom&&(!recipe||recipe.enabled===false))throw Error('Recipe is disabled or missing.');
 if(!custom){
  const source=await documentFromUuid(recipe.outputUuid);
  const sender=game.users.get(senderId);
  if(!source||!(sender?.isGM||source.testUserPermission(sender,'OBSERVER')))throw Error('You do not have permission to view this recipe Item.');
 }
 const q=toolEligible(actor);if(!q.carried||!q.proficient)throw Error('Carried Cook’s Utensils and proficiency required.');
 const plan=custom?planCustomCooking(actor,tier,p.selected,mappings,herbs):planCooking(actor,recipe,batch,mappings,herbs);
 if(custom&&!Object.keys(plan.cost).length)throw Error('Experimental cooking needs selected reagents.');
 const actual=custom?{tier,portions:plan.portions,foodUnits:plan.portions,cost:plan.cost,name:'Experimental Meal',effects:''}:recipe;
 if(typeof actor.rollToolCheck!=='function')throw Error('Native dnd5e tool check unavailable.');
 const result=await actor.rollToolCheck({tool:'cook',ability:'wis',target:plan.dc},{configure:false},
  {create:true,data:{flavor:'Cooking · Wisdom (Cook’s Utensils) · DC '+plan.dc}});
 const roll=Array.isArray(result)?result[0]:result?.rolls?.[0]||result;
 if(!Number.isFinite(Number(roll?.total)))throw Error('Cooking check cancelled.');
 const margin=Number(roll.total)-plan.dc,quality=margin<=-5?'ruined':margin<0?'mundane':'success';
 const qty=quality==='ruined'?0:plan.portions+(margin>=10?Math.floor(plan.portions/2):0);
 let output=actual,source=null,created=null;
 if(!custom)source=await documentFromUuid(recipe.outputUuid);
 if(custom&&quality==='success'){
  const pool=cookingBuffItems();
  if(!pool.length)throw Error('Populate Cooking Buff Items in GM Setup first.');
  const result=rollBuffs(pool,tier,plan.cost);
  output={...actual,id:'cook-custom-'+foundry.utils.randomID(14),name:String(p.name||'').trim().slice(0,100)||'Experimental '+tier+' Meal',
   description:String(p.description||'').trim().slice(0,1000),effects:result.effects,generated:true};
 }
 const undo=await spend(actor,plan.consume);
 try{
  if(custom&&quality==='success'){
   // GM creates a durable World Item; its visibility is then controlled via standard Item permissions.
   created=await saveWorldMealRecipe(output);
   source=created;
  }
  if(qty)await actor.createEmbeddedDocuments('Item',[mealItem(output,qty,plan.totalValue,quality,source)]);
 }catch(e){
  if(created)try{await created.delete();await game.settings.set(MID,'cookingRecipes',cookingCatalog().filter(r=>r.id!==output.id));}catch(error){console.error('Cooking recipe rollback failed',error);}
  await undo();throw e;
 }
 await ChatMessage.create({speaker:ChatMessage.getSpeaker({actor}),content:'<p><strong>Cooking:</strong> '+escape(output.name)+' · DC '+plan.dc+' · result '+roll.total+' · '+quality+' · '+qty+' portions. Preparation '+plan.preparationHours+' hours.'+
  (custom&&quality==='success'?'<br>Rolled effects: '+escape(output.effects):'')+'</p>'});
 return output.name+': '+qty+' portions ('+quality+').'+(created?' Permanent recipe saved to Cooking Meals folder.':'');
}
export async function cookingSeed(){return 0;} // Defaults now require explicit GM population.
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
