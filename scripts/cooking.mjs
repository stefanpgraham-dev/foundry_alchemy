// Cooking subsystem — initial Foundry v14 pass. Recipes are imported from data/cooking-recipes.json.
// Everything that moves inventory, teaches knowledge or applies meal effects runs on the GM.
import {findMatchedInventory,getQty,identity} from './inventory.mjs';
import {rollBuffs,normalizeBuff,eligibleBuffs,reagentPrice,RECIPE_PORTIONS,MEAL_TIERS,validateBuffCatalog,MAX_EFFECTS,validateExperimentalCost,rollExperimentalBuffs} from './cooking-generator.mjs';
import {cookingConfig,cookingRecipes,visibleRecipe,worldItemFromUuid,foodSourceOptions,addFoodSource,removeFoodSource,changeFoodSource,setFolder,folderItems,populateMeals,populateBuffs,linkMealOutput,saveWorldMealRecipe,documentFromUuid,importCookingIngredients,MEAL_ICON,MEAL_DURATION,MEAL_EAT_TIME,mealTimingDescription,needsCookingIcon,refreshCookingCatalogue,recipeEffects,mealDescription,mealIcon,mealEffectDuration,isBundledMeal,mealGroup,duplicateMealRecipe,validateMealCatalogue,copyCustomIngredient} from './cooking-sources.mjs';
const MID='alchemy-workbench';
const PRICE={common:15,rare:125,exotic:400};
const TIER_DC={common:10,rare:15,exotic:20};
const TIER_HOURS={common:0.5,rare:2,exotic:8};
const TIER_EAT=MEAL_EAT_TIME;
const TIER_DURATION=MEAL_DURATION;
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
// Cooking consumes prepared reagents from the same source mappings as Alchemy.
function regRows(actor,map){
 return findMatchedInventory(actor,map).map(x=>({item:x.item,quantity:x.quantity,key:x.key,weight:1}));
}
const ingredientUnitPrice=row=>{
 const actual=Number(row.item.system?.price?.value);
 return Number.isFinite(actual)&&actual>0?actual:PRICE[row.key.split('_')[0]]||0;
};
const weightFor=(key,required)=>{
 const t=key.split('_')[0],rt=required.split('_')[0],colour=key.split('_')[1],rc=required.split('_')[1];
 if(colour!==rc)return 0;
 const ranks={common:0,rare:1,exotic:2};return ranks[t]>=ranks[rt]?3**(ranks[t]-ranks[rt]):0;
};
export function planCooking(actor,recipe,batch,mappings,herbs,config=cookingSettings(),selectedIds=null,baseId=null){
 if(!Number.isSafeInteger(batch)||batch<1||batch>100)throw Error('Batch must be 1–100.');
 const capacity=Number(config.capacity??10),portions=recipe.portions*batch;
 if(capacity>0&&portions>capacity)throw Error('Cooking facility supports '+capacity+' planned portions.');
 const taken=new Map(),use=(item,qty)=>taken.set(item.id,(taken.get(item.id)||0)+qty);
 const remain=item=>getQty(item)-(taken.get(item.id)||0);
 let foodNeed=(recipe.foodUnits??recipe.portions)*batch,foodValue=0;
 for(const row of inventoryRows(actor,config).filter(r=>baseId!==null?r.item.id===baseId:selectedIds===null||selectedIds.includes(r.item.id))){
  if(foodNeed<=0)break;
  const max=Math.min(remain(row.item),Math.ceil(foodNeed/row.units));
  if(!max)continue;
  const count=Math.min(max,Math.ceil(foodNeed/row.units));
  if(count>0){use(row.item,count);foodNeed-=count*row.units;foodValue+=count*Number(row.item.system?.price?.value??0);}
 }
 if(foodNeed>0.0001)throw Error('Not enough mapped Food Supply units. Required: '+(recipe.foodUnits??recipe.portions)*batch+'.');
 const rows=regRows(actor,mappings,herbs).filter(r=>selectedIds===null||selectedIds.includes(r.item.id)),cost=Object.entries(recipe.cost||{}).sort((a,b)=>(PRICE[b[0].split('_')[0]]||0)-(PRICE[a[0].split('_')[0]]||0));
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
   reagentValue+=count*ingredientUnitPrice(row);
  }
  if(needed>0)throw Error('Missing '+needed+' equivalent units of '+key.replace('_',' ')+'.');
 }
 return {consume:[...taken].map(([id,quantity])=>({id,quantity})),portions,foodValue,reagentValue,
   totalValue:foodValue+reagentValue,preparationHours:recipe.hoursOverride??TIER_HOURS[recipe.tier],dc:recipe.dcOverride??TIER_DC[recipe.tier]};
}

export function planCustomCooking(actor,tier,selections,mappings,herbs,config=cookingSettings(),batch=1,baseId=null){
 if(!TIER_DC[tier])throw Error('Select Common, Rare or Exotic.');
 const portions=RECIPE_PORTIONS[tier],foodPlan=planCooking(actor,{tier,portions,foodUnits:portions,cost:{}},batch,mappings,herbs,config,null,baseId);
 const rows=regRows(actor,mappings,herbs);
 const reserved=new Map(foodPlan.consume.map(x=>[x.id,x.quantity]));
 const cost={},consume=[...foodPlan.consume],merged=new Map(consume.map(x=>[x.id,x.quantity]));
 for(const raw of selections||[]){
  const id=String(raw.id||''),key=String(raw.key||''),quantity=Number(raw.quantity);
  if(!Number.isSafeInteger(quantity)||quantity<1||quantity>100000||!/^(common|rare|exotic)_(curative|poisonous|reactive)$/.test(key))throw Error('Invalid custom Cooking reagent.');
  const row=rows.find(r=>r.item.id===id&&r.key===key);
  if(!row)throw Error('This reagent Item is not mapped to '+key+'.');
  const count=(merged.get(id)||0)+quantity;
  if(getQty(row.item)<count)throw Error('Insufficient '+row.item.name+'. Food and reagent cannot use the same unit.');
  merged.set(id,count);cost[key]=(cost[key]||0)+quantity;
 }
 for(const key of Object.keys(cost)){if(cost[key]%batch!==0)throw Error('Reagent quantities must divide evenly across the batch.');cost[key]/=batch;}
 validateExperimentalCost(tier,cost);
 const reagentValue=[...merged].reduce((sum,[id,q])=>{
  const initial=reserved.get(id)||0,count=q-initial;
  if(count<1)return sum;
  const row=rows.find(r=>r.item.id===id);
  return sum+count*ingredientUnitPrice(row);
 },0);
 for(const [id,quantity] of merged)if(!reserved.has(id))consume.push({id,quantity});
 else consume.find(x=>x.id===id).quantity=quantity;
 return {...foodPlan,consume,cost,reagentValue,totalValue:foodPlan.foodValue+reagentValue,
   budget:reagentPrice(cost)/15};
}
// Reagent sliders are per recipe, reserving the actual batch's base food first.
function selectionRows(app,tier,batch,config){
 if(!app.cookingBaseId)return regRows(app.actor,app.services.mappings(),app.services.herbs);
 let food;
 try{const portions=RECIPE_PORTIONS[tier];food=planCooking(app.actor,{tier,portions,foodUnits:portions,cost:{}},batch,app.services.mappings(),app.services.herbs,config,null,app.cookingBaseId);}
 catch{food={consume:[]};}
 const reserved=new Map(food.consume.map(x=>[x.id,x.quantity]));
 return regRows(app.actor,app.services.mappings(),app.services.herbs)
 .map(r=>({...r,quantity:Math.max(0,r.quantity-(reserved.get(r.item.id)||0))})).filter(r=>r.quantity>0);
}
export function cookingBatchGroups(rows,batch){
 return groupCookingReagents(rows).map(g=>({...g,maxPerBatch:Math.floor(g.available/batch)})).filter(g=>g.maxPerBatch>0);
}
// One slider per reagent category, allocating pooled quantities across actor stacks.
export function groupCookingReagents(rows){
 const groups=new Map();
 for(const row of rows){
  if(!groups.has(row.key))groups.set(row.key,{key:row.key,available:0,stacks:[],img:row.item.img});
  const group=groups.get(row.key);
  group.available+=Number(row.quantity);
  group.stacks.push({id:row.item.id,quantity:Number(row.quantity)});
 }
 const tiers={common:0,rare:1,exotic:2};
 return [...groups.values()].sort((a,b)=>a.key.split('_')[1].localeCompare(b.key.split('_')[1])||(tiers[a.key.split('_')[0]]-tiers[b.key.split('_')[0]]));
}
// Allocate total batch quantities over actual stacks. A per-recipe unit may
// span stacks, so the GM validates totals and derives the per-recipe cost.
export function allocateCookingReagents(groups,values,batch){
 const selections=[];
 for(const [key,raw] of Object.entries(values||{})){
  const qty=Number(raw);if(!Number.isSafeInteger(qty)||qty<0||qty>1000)throw Error('Invalid reagent quantity for '+key.replace('_',' ')+'.');
  if(!qty)continue;
  const group=groups.find(g=>g.key===key);
  let remaining=qty*batch;
  if(!group||remaining>group.available)throw Error('Missing '+(remaining-(group?.available||0))+' '+key.replace('_',' ')+' reagents for this batch.');
  for(const stack of group.stacks){const quantity=Math.min(remaining,stack.quantity);if(quantity>0)selections.push({id:stack.id,key,quantity});remaining-=quantity;}
 }
 return selections;
}
const selectedInputs=(app,tier,batch,config)=>allocateCookingReagents(groupCookingReagents(selectionRows(app,tier,batch,config)),app.cookingReagentQuantities,batch);
const pretty=s=>String(s).replaceAll('_',' ').replace(/\b\w/g,c=>c.toUpperCase());
export function canCookRecipe(actor,recipe,map,herbs,config,qualified){
 if(!qualified)return false;
 // The workflow requires one selected food stack, not a sum across stacks.
 return inventoryRows(actor,config).some(row=>{
  try{planCooking(actor,recipe,1,map,herbs,config,null,row.item.id);return true;}catch{return false;}
 });
}
export function cookingView(app){
 const actor=app.actor,config=cookingSettings(),list=cookingRecipesFor(actor),map=app.services.mappings(),herbs=app.services.herbs;
 const batch=Number(app.cookingBatch)||1,images=x=>{const img=worldItemFromUuid(x?.outputUuid)?.img;return needsCookingIcon(img)||img===MEAL_ICON?mealIcon(x?.tier):img;};
 const searchable=String(app.cookingSearch||'').toLowerCase(),tool=toolEligible(actor),qual=tool.carried&&tool.proficient;
 const craftability=new Map(list.map(r=>[r.id,canCookRecipe(actor,r,map,herbs,config,qual)]));
 const cultures=['General',...new Set(list.filter(isBundledMeal).map(r=>r.culture||'General').filter(c=>c!=='General')),'Custom'];
 const group=r=>isBundledMeal(r)?r.culture||'General':'Custom';
 const visibleRecipes=list.filter(r=>(!app.cookingCraftableOnly||craftability.get(r.id))&&(!app.cookingCulture||group(r)===app.cookingCulture));
 let chosenId=app.cookingChoice||visibleRecipes[0]?.id||'custom';
 if(chosenId.startsWith('custom:')){app.cookingTier=chosenId.slice(7);chosenId='custom';}
 if(chosenId!=='custom'&&!visibleRecipes.some(r=>r.id===chosenId))chosenId=visibleRecipes[0]?.id||'custom';
 app.cookingChoice=chosenId;
 const custom=chosenId==='custom',recipe=custom?null:list.find(x=>x.id===chosenId);
 const tier=custom?(MEAL_TIERS.includes(app.cookingTier)?app.cookingTier:'common'):recipe.tier;
 const amount=custom?RECIPE_PORTIONS[tier]:recipe.portions,foodUnits=recipe?.foodUnits??amount,dc=recipe?.dcOverride??TIER_DC[tier],hours=recipe?.hoursOverride??TIER_HOURS[tier];
 const foodRows=inventoryRows(actor,config),baseRow=foodRows.find(r=>r.item.id===app.cookingBaseId),foodOwned=baseRow?baseRow.units*baseRow.quantity:0;
 const cards=[{id:'custom',name:'Experimental Cooking',tier:'Choose meal tier',custom:true},...visibleRecipes].filter(r=>(r.name+' '+(r.culture||'')).toLowerCase().includes(searchable)).map(r=>
 '<button class="awb-recipe-card '+(r.id===chosenId?'selected':'')+' '+(!r.custom&&!craftability.get(r.id)?'unavailable':'')+'" type="button" data-cooking-choice="'+escape(r.id)+'" data-item-uuid="'+escape(r.outputUuid||'')+'"><img class="awb-art" src="'+escape(r.custom?mealIcon(app.cookingTier):images(r))+'" alt=""><span class="awb-recipe-content"><strong>'+escape(r.name)+'</strong><small>'+escape(r.custom?'Build your own meal':(r.culture||'General')+' · '+pretty(r.tier)+(craftability.get(r.id)?'':' · Requirements not met'))+'</small></span></button>').join('');
 let plan=null,problem='';
 try{
  if(!app.cookingBaseId)throw Error('Choose a base ingredient.');
  if(custom){
   plan=planCustomCooking(actor,tier,selectedInputs(app,tier,batch,config),map,herbs,config,batch,app.cookingBaseId);
   if(!Object.keys(plan.cost).length&&tier!=='common')throw Error('Rare and Exotic meals require at least one prepared reagent per recipe.');
   rollExperimentalBuffs(cookingBuffItems(),tier,plan.cost,()=>0.5);
  }else plan=planCooking(actor,recipe,batch,map,herbs,config,app.cookingSelectedIds??null,app.cookingBaseId);
 }catch(e){problem=e.message;plan=null;}
 const values=app.cookingReagentQuantities||{},groups=custom?groupCookingReagents(selectionRows(app,tier,batch,config)):[];
 if(custom)for(const [key,qty] of Object.entries(values))if(qty>0&&!groups.some(g=>g.key===key))groups.push({key,available:0,stacks:[]});
 const stackOptions=groups.map(group=>{
  const qty=Number(values[group.key])||0,title=pretty(group.key),available=group.available,total=qty*batch,sourceItem=actor.items.get(group.stacks[0]?.id),key=escape(group.key);
  const locked=Object.entries(values).some(([k,v])=>k!==group.key&&k.split('_')[1]===group.key.split('_')[1]&&Number(v)>0),full=Object.values(values).reduce((n,v)=>n+Number(v),0)>=MAX_EFFECTS[tier];
  return '<div class="awb-cooking-reagent" data-item-uuid="'+escape(sourceItem?.uuid||'')+'"><img src="'+escape(sourceItem?.img||'icons/consumables/potions/potion-bottle-corked-red.webp')+'" alt="" class="awb-art"><div class="awb-cooking-reagent-body"><div class="awb-cooking-reagent-head"><strong>'+escape(title)+'</strong><small class="'+(total>available?'awb-text-warning':'')+'">'+total+' required / '+available+' available'+(locked?' · Other rarity selected':'')+'</small></div><div class="awb-cooking-quantity"><button type="button" data-action="cooking-reagent-minus" data-cooking-key="'+key+'" '+(qty<=0?'disabled':'')+'>−</button><input aria-label="'+escape(title)+' per recipe" type="number" min="0" max="'+MAX_EFFECTS[tier]+'" step="1" data-cooking-qty="'+key+'" value="'+qty+'" '+(locked?'disabled':'')+'><button type="button" data-action="cooking-reagent-plus" data-cooking-key="'+key+'" '+((qty+1)*batch>available||locked||full?'disabled':'')+'>+</button><small>per recipe</small></div></div></div>';
 }).join('');
 const baseControl='<label class="awb-field"><span>Base ingredient</span><select data-cooking-base><option value="">Choose base food from inventory</option>'+foodRows.map(r=>'<option value="'+escape(r.item.id)+'" '+(r.item.id===app.cookingBaseId?'selected':'')+'>'+escape(r.item.name)+' · '+r.quantity+' items / '+(r.quantity*r.units)+' food units</option>').join('')+'</select></label>';
 const requirements='<div class="awb-summary"><div class="awb-summary-row"><span>Planned output</span><strong>'+amount*batch+' portions / '+(config.capacity??10)+' capacity</strong></div><div class="awb-summary-row"><span>Base food</span><strong class="'+(foodOwned<foodUnits*batch?'awb-text-warning':'')+'">'+foodUnits*batch+' units required / '+foodOwned+' available</strong></div></div>';
 const summary=plan?'<div class="awb-summary"><div class="awb-summary-row"><span>Consumed</span><strong>'+escape(plan.consume.map(x=>actor.items.get(x.id)?.name+' ×'+x.quantity).join(', '))+'</strong></div><div class="awb-summary-row"><span>Ingredient value</span><strong>'+plan.totalValue.toFixed(2)+' gp</strong></div></div>':'<p class="awb-alert awb-alert-warn">'+escape(problem||'Insufficient ingredients')+'</p>';
 const tierPicker=custom?'<label class="awb-field"><span>Meal tier</span><select data-cooking-tier>'+MEAL_TIERS.map(t=>'<option value="'+t+'" '+(tier===t?'selected':'')+'>'+pretty(t)+' · '+RECIPE_PORTIONS[t]+' portions per recipe</option>').join('')+'</select></label>':'';
 const recipeDetail=custom?'<h3>Recipe reagents</h3><p class="awb-muted">One effect roll per reagent assigned to a recipe; batch size only multiplies the required ingredients and portions. Choose one rarity per category. Maximum '+MAX_EFFECTS[tier]+' rolls. '+(tier==='common'?'Reagents are optional.':'At least one prepared reagent per recipe is required.')+'</p><div class="awb-cooking-reagent-list">'+(stackOptions||'<p>No prepared reagents available.</p>')+'</div><p class="awb-muted">Selected reagent properties influence possible effects; the actual effects are determined by the cooking result.</p><label class="awb-field"><span>Optional meal name</span><input data-cooking-name maxlength="100" value="'+escape(app.cookingName||'')+'" placeholder="Generated name if blank"></label><label class="awb-field"><span>Optional flavour description</span><textarea data-cooking-description rows="2">'+escape(app.cookingDescription||'')+'</textarea></label>':
 '<p>'+escape(recipe.effects||'')+'</p><h3>Recipe requirements</h3><div class="awb-material-list">'+Object.entries(recipe.cost||{}).map(([k,q])=>'<span class="awb-material">'+escape(pretty(k))+' ×'+q*batch+' ('+q+' per recipe)</span>').join('')+'</div><p class="awb-muted">Higher-tier reagents of the same category may substitute under the usual rules.</p><details class="awb-advanced"><summary>Advanced allocation options</summary><div class="awb-ingredient-picks">'+regRows(actor,map,herbs).map(r=>'<label data-item-uuid="'+escape(r.item.uuid)+'"><input type="checkbox" data-cooking-stack="'+escape(r.item.id)+'" '+(app.cookingSelectedIds==null||app.cookingSelectedIds.includes(r.item.id)?'checked':'')+'> '+escape(r.item.name)+' ×'+r.quantity+'</label>').join('')+'</div></details>';
 const ready=[...actor.items].filter(it=>it.getFlag?.(MID,'cookingMeal')&&getQty(it)>0);
 const batchControl='<div class="awb-batch-control"><div><strong>Batch size</strong><small>'+amount+' portions per recipe · one check</small></div><div class="awb-stepper"><button type="button" data-action="cooking-batch-minus" '+(batch<=1?'disabled':'')+'>−</button><output>'+batch+'</output><button type="button" data-action="cooking-batch-plus" '+(batch>=100||(Number(config.capacity??10)>0&&(batch+1)*amount>Number(config.capacity??10))?'disabled':'')+'>+</button></div></div>';
 return '<div class="awb-brew-layout"><section class="awb-panel awb-browser"><div class="awb-panel-heading"><h2>Cooking recipes</h2><span class="awb-tag">'+visibleRecipes.length+' recipes</span></div><label class="awb-search-wrap"><i class="fas fa-search"></i><input data-cooking-search placeholder="Search recipes…" value="'+escape(app.cookingSearch||'')+'"></label><label class="awb-field"><span>Cuisine</span><select data-cooking-culture><option value="">All cuisines</option>'+cultures.map(c=>'<option value="'+escape(c)+'" '+(app.cookingCulture===c?'selected':'')+'>'+escape(c)+'</option>').join('')+'</select></label><label class="awb-switch"><input data-cooking-craftable-only type="checkbox" '+(app.cookingCraftableOnly===true?'checked':'')+'><span>Show craftable recipes only</span></label><div class="awb-recipe-list">'+(cards||'<p>No matching recipes.</p>')+'</div></section>'+
 '<section class="awb-panel awb-detail"><div class="awb-craft-detail-scroll"><div class="awb-detail-head"><img class="awb-art awb-featured" src="'+escape(custom?mealIcon(tier):images(recipe))+'" alt=""><div><p class="awb-eyebrow">'+escape(pretty(tier))+'</p><h2>'+escape(custom?'Experimental Meal':recipe.name)+'</h2><div class="awb-pills"><span class="awb-tag">DC '+dc+'</span><span class="awb-tag">'+hours+' hours</span><span class="awb-tag">'+amount+' portions per recipe</span><span class="awb-tag">'+(MEAL_DURATION[tier]/3600)+'h effects</span></div></div></div>'+tierPicker+baseControl+requirements+recipeDetail+'<h3>Ingredient expenditure</h3>'+summary+
 (!qual?'<p class="awb-alert awb-alert-warn">Carried Cook’s Utensils and proficiency required.</p>':'')+
 '<details class="awb-advanced"><summary>Prepared meals ('+ready.length+')</summary><div class="awb-mapping-list">'+(ready.map(it=>'<div class="awb-mapping-card" data-item-uuid="'+escape(it.uuid)+'"><strong>'+escape(it.name)+'</strong><small>×'+getQty(it)+'</small><button type="button" data-action="cooking-eat" data-cooking-item="'+escape(it.id)+'">Eat Portion</button></div>').join('')||'<p>No meals prepared.</p>')+'</div></details></div>'+
 '<div class="awb-craft-footer">'+batchControl+'<div class="awb-bottom"><div><strong>'+amount*batch+' portions · DC '+dc+'</strong><small>Preparation: '+hours+' hours</small><small>'+(!plan?escape(problem):!qual?'Cook’s Utensils required':'Ingredients ready')+'</small></div><button type="button" class="awb-primary" data-action="'+(custom?'cooking-custom':'cooking-cook')+'" '+(!plan||!qual||app.busy?'disabled':'')+'><i class="fas fa-utensils"></i> Cook '+amount*batch+' portions</button></div></div></section></div>';
}
export function cookingInput(app,event){
 const el=event.target;
 if(el.matches?.('[data-cooking-choice]')){app.cookingChoice=el.dataset.cookingChoice;app.cookingBatch=1;app.cookingReagentQuantities={};app.cookingSelectedIds=null;void app.render();return true;}
 if(el.matches?.('[data-cooking-base]')){if(event.type==='change'){app.cookingBaseId=el.value||null;void app.render();}return true;}
 if(el.matches?.('[data-cooking-tier]')){if(event.type==='change'){app.cookingTier=el.value;void app.render();}return true;}
 if(el.matches?.('[data-cooking-search]')){app.cookingSearch=el.value;if(event.type==='input')void app.render();return true;}
 if(el.matches?.('[data-cooking-culture]')){if(event.type==='change'){app.cookingCulture=el.value;void app.render();}return true;}
 if(el.matches?.('[data-cooking-craftable-only]')){app.cookingCraftableOnly=el.checked;void app.render();return true;}
 if(el.matches?.('[data-cooking-stack]')){app.cookingSelectedIds=[...app.element.querySelectorAll('[data-cooking-stack]:checked')].map(i=>i.dataset.cookingStack);void app.render();return true;}
 if(el.matches?.('[data-cooking-name]')){app.cookingName=el.value;return true;}
 if(el.matches?.('[data-cooking-description]')){app.cookingDescription=el.value;return true;}
 if(el.matches?.('[data-cooking-qty]')){
  if(event.type==='change'){setReagentQuantity(app,el.dataset.cookingQty,Number(el.value));void app.render();}
  return true;
 }
 return false;
}
function setReagentQuantity(app,key,n){
 const values=app.cookingReagentQuantities??={},tier=app.cookingTier||'common',old=Number(values[key])||0;
 if(!Number.isSafeInteger(n)||n<0)return;
 // Always permit decreases even when a tier change leaves too many slots.
 if(n>old&&(Object.entries(values).some(([k,v])=>k!==key&&k.split('_')[1]===key.split('_')[1]&&Number(v)>0)||Object.entries(values).reduce((sum,[k,v])=>sum+(k===key?0:Number(v)),0)+n>MAX_EFFECTS[tier]))return;
 values[key]=n;
}
export async function cookingAction(app,action,target){
 if(action==='cooking-reagent-plus'||action==='cooking-reagent-minus'){const key=target.dataset.cookingKey;setReagentQuantity(app,key,Math.max(0,(Number(app.cookingReagentQuantities?.[key])||0)+(action.endsWith('plus')?1:-1)));return;}
 if(action==='cooking-batch-plus'||action==='cooking-batch-minus'){
  app.cookingBatch=Math.max(1,Math.min(100,(app.cookingBatch||1)+(action.endsWith('plus')?1:-1)));return;
 }
 if(action==='cooking-cook'||action==='cooking-custom'){
  const custom=action==='cooking-custom',recipe=cookingRecipesFor(app.actor).find(r=>r.id===app.cookingChoice);
  if(!custom&&!recipe)throw Error('Choose a visible recipe.');
  const tier=custom?(app.cookingTier||'common'):recipe.tier;
  const batch=app.cookingBatch||1,config=cookingSettings();
  if(!app.cookingBaseId)throw Error('Choose a base ingredient.');
  const confirm=await foundry.applications.api.DialogV2.confirm({
   window:{title:'Confirm Cooking'},content:'<p>Spend ingredients and make a Wisdom (Cook’s Utensils) DC '+(recipe?.dcOverride??TIER_DC[tier])+' check? '+(recipe?.hoursOverride??TIER_HOURS[tier])+' hours of cooking.</p>',
   yes:{label:'Roll & Cook'},no:{label:'Cancel'},rejectClose:false});
  if(!confirm)return;
  const data=custom?{mode:'cookingCustom',tier,batch,baseId:app.cookingBaseId,selected:selectedInputs(app,tier,batch,config),
      name:app.cookingName||'',description:app.cookingDescription||''}:
      {mode:'cookingCook',recipeId:recipe.id,batch,baseId:app.cookingBaseId,selectedIds:app.cookingSelectedIds??null};
  app.notice={text:await app.services.submit({...data,actorId:app.actor.id}),kind:'good'};
  if(custom){app.cookingReagentQuantities={};app.cookingName='';app.cookingDescription='';}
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
 const data=source?.toObject?.()||{name:recipe.name,type:'consumable',img:mealIcon(recipe.tier),system:{description:{value:''}},effects:[]};
 delete data._id;delete data.folder;delete data.ownership;delete data.sort;
 data.name=recipe.name+(quality==='mundane'?' (Ordinary)':'');
 if(isBundledMeal(recipe)||needsCookingIcon(data.img)||data.img===MEAL_ICON)data.img=mealIcon(recipe.tier);
 data.system??={};data.system.quantity=qty;
 data.system.price={value:each,denomination:'gp'};
 data.system.rarity=recipe.tier==='exotic'?'veryRare':recipe.tier==='rare'?'rare':'common';
 if(quality==='mundane')data.effects=[]; // No magical automation on a failed check.
 else data.effects=recipeEffects(recipe,source);
 data.flags??={};data.flags[MID]??={};
 delete data.flags[MID].cookingRecipe;
 data.flags[MID].cookingMeal={recipeId:recipe.id,tier:recipe.tier,effects:recipe.effects,
  duration:TIER_DURATION[recipe.tier],eatTime:TIER_EAT[recipe.tier],mundane:quality==='mundane'};
 const flavor=recipe.description||recipe.flavor||'';
 data.system.description={value:(flavor?'<p>'+escape(flavor)+'</p>':'')+mealTimingDescription(recipe,{mundane:quality==='mundane'})};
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
    data.duration={seconds:mealEffectDuration(data,meal.tier),startTime:game.time.worldTime};
    data.flags??={};data.flags[MID]={...(data.flags[MID]||{}),cookingActive:true};
    return data;
   });
   if(!configured.length)configured.push({name:'Meal: '+item.name,img:item.img,origin:item.uuid,
    duration:{seconds:meal.duration,startTime:game.time.worldTime},changes:[],
    flags:{[MID]:{cookingActive:true,description:effectText}}});
   await actor.createEmbeddedDocuments('ActiveEffect',configured);
  }
  await ChatMessage.create({speaker:ChatMessage.getSpeaker({actor}),content:'<p><strong>Cooking meal:</strong> '+escape(item.name)+'.</p>'+mealTimingDescription(meal,{mundane:meal.mundane})});
  return 'Meal consumed.';
 }
 if(!cookingEnabled())throw Error('Cooking is disabled in GM Setup.');
 const custom=p.mode==='cookingCustom',tier=custom?String(p.tier):null,batch=Number(p.batch);
 const recipe=custom?null:cookingCatalog().find(r=>r.id===p.recipeId);
 if(!custom&&(!recipe||recipe.enabled===false))throw Error('Recipe is disabled or missing.');
 if(!custom){
  const source=await documentFromUuid(recipe.outputUuid);
  const sender=game.users.get(senderId);
  if(!source||!(sender?.isGM||source.testUserPermission(sender,'OBSERVER')))throw Error('You do not have permission to view this recipe Item.');
 }
 const q=toolEligible(actor);if(!q.carried||!q.proficient)throw Error('Carried Cook’s Utensils and proficiency required.');
 if(typeof p.baseId!=='string'||!p.baseId)throw Error('Choose a base ingredient.');
 const plan=custom?planCustomCooking(actor,tier,p.selected,mappings,herbs,cookingSettings(),batch,p.baseId):planCooking(actor,recipe,batch,mappings,herbs,cookingSettings(),p.selectedIds??null,p.baseId);
 if(custom&&!Object.keys(plan.cost).length&&tier!=='common')throw Error('Rare and Exotic experiments require prepared reagents.');
 if(custom)rollExperimentalBuffs(cookingBuffItems(),tier,plan.cost,()=>0.5);
 const actual=custom?{tier,portions:RECIPE_PORTIONS[tier],foodUnits:RECIPE_PORTIONS[tier],cost:plan.cost,name:'Experimental Meal',effects:''}:recipe;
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
  const result=rollExperimentalBuffs(pool,tier,plan.cost);
  output={...actual,id:'cook-custom-'+foundry.utils.randomID(14),culture:'Custom',name:String(p.name||'').trim().slice(0,100)||'Experimental '+tier+' Meal',
   description:String(p.description||'').trim().slice(0,1000),effects:result.effects,buffIds:result.buffs.map(x=>x.id),generated:true};
 }
 const undo=await spend(actor,plan.consume);
 try{
  if(custom&&quality==='success'){
   // GM creates a durable World Item; its visibility is then controlled via standard Item permissions.
   created=await saveWorldMealRecipe(output,'',game.users.get(senderId));
   source=created;
  }
  if(qty)await actor.createEmbeddedDocuments('Item',[mealItem(output,qty,plan.totalValue,quality,source)]);
 }catch(e){
  if(created)try{await created.delete();await game.settings.set(MID,'cookingRecipes',cookingCatalog().filter(r=>r.id!==output.id));}catch(error){console.error('Cooking recipe rollback failed',error);}
  await undo();throw e;
 }
 await ChatMessage.create({speaker:ChatMessage.getSpeaker({actor}),content:'<p><strong>Cooking:</strong> '+escape(output.name)+' · DC '+plan.dc+' · result '+roll.total+' · '+quality+' · '+qty+' portions. Preparation '+plan.preparationHours+' hours.'+
  (custom&&quality==='success'?'<br>Rolled effects: '+escape(output.effects):'')+'</p>'});
 return output.name+': '+qty+' portions ('+quality+').'+(created?' Recipe discovered.':'');
}
export async function cookingSeed(){return 0;} // Defaults now require explicit GM population.

export function cookingSetupView(app){
 if(!game.user?.isGM)return '<p>GM only.</p>';
 const cfg=cookingSettings(),catalog=[...cookingCatalog()].sort((a,b)=>a.name.localeCompare(b.name)),selected=catalog.find(r=>r.id===app.cookingEditId)||catalog[0];
 app.cookingEditId=selected?.id||'';
 const folders=game.folders?.contents?.filter(f=>f.type==='Item')||[];
 const folderSelect=(key,label)=>'<label class="awb-field"><span>'+label+'</span><select data-cooking-folder="'+key+'">'+
  '<option value="">Choose an Item folder</option>'+folders.map(folder=>'<option value="'+escape(folder.id)+'" '+(cfg[key]===folder.id?'selected':'')+'>'+escape(folder.name)+'</option>').join('')+'</select></label>';
 const base=foodSourceOptions().map(row=>'<div class="awb-mapping-card" data-item-uuid="'+escape(row.uuid)+'">'+
  '<img class="awb-art" src="'+escape(row.img||'icons/consumables/food/bread-loaf-brown.webp')+'"><strong>'+escape(row.name)+'</strong>'+
  '<label>Units / Item <input data-cooking-food-units="'+escape(row.uuid)+'" type="number" min=".01" step=".25" max="100" value="'+row.units+'"></label>'+
  '<button type="button" data-action="gm-cooking-remove-food" data-cooking-uuid="'+escape(row.uuid)+'" title="Remove source"><i class="fas fa-trash"></i></button></div>').join('');
 const options=catalog.map(r=>'<option value="'+escape(r.id)+'" '+(selected?.id===r.id?'selected':'')+'>'+escape(r.name)+' · '+escape(mealGroup(r))+' / '+escape(r.culture||'General')+'</option>').join('');
 const buffCount=cookingBuffItems().length;
 const expanded=id=>(app.ruleSectionsDraft||app.services.ruleSections?.()||{})[id]===true?' open':'';
 const section=(id,title)=>'<details class="awb-config-rollup" data-rule-section="'+id+'"'+expanded(id)+'><summary data-rule-toggle="'+id+'">'+title+'</summary><div class="awb-config-body">';
 const close='</div></details>';
 const reagentKeys=MEAL_TIERS.flatMap(t=>['curative','poisonous','reactive'].map(c=>t+'_'+c));
 return '<section class="awb-panel awb-gm"><div class="awb-panel-heading"><h2>Cooking Rules & Sources</h2><span class="awb-tag">'+catalog.length+' recipes · '+buffCount+' buffs</span></div>'+
 '<p class="awb-muted">Permission to view a mapped meal Item grants permission to cook it. Use standard World Item permissions; there are no actor learning flags.</p>'+
 section('cooking-facility','Facility & meal / buff folders')+'<div class="awb-choice-grid">'+folderSelect('mealFolderId','Cooking Meals root folder (General / Wraeclast / Custom)')+folderSelect('buffFolderId','Cooking Buffs World Item folder')+'</div>'+
 '<label class="awb-field"><span>Cooking facility capacity (planned portions)</span><input data-cooking-capacity type="number" min="1" max="1000" value="'+(cfg.capacity??10)+'"></label>'+
 '<button type="button" class="awb-primary" data-action="gm-cooking-save-config">Save folders and capacity</button>'+
 close+section('cooking-food','Base food sources')+'<p class="awb-muted">Drop a World Item or Item compendium entry (for example Rations). Copy provenance identifies it in actor inventories, independent of the actor Item ID. One unit cannot pay for both food and reagents.</p>'+
 '<div class="awb-mapping-list">'+(base||'<p>No food sources mapped yet. Drag an Item below.</p>')+'</div>'+
 '<div class="awb-recipe-drop" data-cooking-drop="food"><i class="fas fa-bread-slice"></i> Drop base Food Item here — World or compendium</div>'+
 '<button type="button" data-action="gm-cooking-save-food">Save Food Supply values</button>'+
 close+section('cooking-imports','Import raw ingredients, meals & buffs')+'<h3>Cooking raw ingredients</h3><p class="awb-muted">Select a dedicated Cooking Ingredients root above. Sync creates cultural, General, Shared and Custom folders. All subfolders are scanned for reagent preparation; Cooking ingredients never enter herb gathering tables.</p>'+
 ['ingredients','meals','buffs'].map(kind=>'<div class="awb-recipe-toolbar"><strong>'+pretty(kind)+'</strong><label><input type="checkbox" data-cooking-remove-custom="'+kind+'"> Remove custom items from directory</label><button type="button" data-action="gm-cooking-refresh-'+kind+'">'+(kind==='ingredients'?'Sync Ingredients from Module':'Refresh from Module')+'</button></div>').join('')+
 '<p class="awb-muted">Ingredient and meal sync restores bundled templates exactly, retains their UUIDs and permissions, and moves unrecognised custom Items into Custom. Remove custom items is optional and requires confirmation. Meal availability is preserved.</p>'+
 '<div class="awb-recipe-drop" data-cooking-drop="ingredient"><i class="fas fa-leaf"></i> Drop an ingredient Item here to copy as Custom</div>'+
 '<div class="awb-recipe-drop" data-cooking-drop="buff"><i class="fas fa-wand-magic-sparkles"></i> Drop a custom Buff Item to copy into the Cooking Buff folder</div>'+
 close+section('cooking-recipes','Recipe editor & validation')+
 '<label class="awb-field"><span>Recipe</span><select data-cooking-edit-id>'+options+'</select></label>'+
 (selected?'<div class="awb-recipe-editor"><h3>'+escape(selected.name)+'</h3>'+
 '<div class="awb-recipe-drop awb-recipe-output" data-cooking-drop="meal" data-item-uuid="'+escape(selected.outputUuid||'')+'">'+
 '<img class="awb-art awb-featured" src="'+escape(worldItemFromUuid(selected.outputUuid)?.img||mealIcon(selected.tier))+'">'+
 '<span>Output Item: '+escape(selected.outputUuid||'Unlinked — drag World Item or compendium Item here')+'</span></div>'+
 (isBundledMeal(selected)?'<p class="awb-muted">Bundled recipe: availability and Item permissions may be changed. Duplicate as Custom to edit recipe details.</p>':'')+
 '<fieldset '+(isBundledMeal(selected)?'disabled':'')+'><label class="awb-field"><span>Recipe name</span><input data-cooking-edit="name" value="'+escape(selected.name)+'"></label>'+
 '<div class="awb-choice-grid"><label>Tier <select data-cooking-field="tier">'+MEAL_TIERS.map(t=>'<option '+(t===selected.tier?'selected':'')+' value="'+t+'">'+t+'</option>').join('')+'</select></label>'+
 '<label>Portions <input type="number" min="1" max="100" data-cooking-field="portions" value="'+selected.portions+'"></label>'+
 '<label>Food Units <input type="number" min="1" max="100" data-cooking-field="foodUnits" value="'+(selected.foodUnits??selected.portions)+'"></label></div>'+
 '<h4>Required reagents per recipe</h4><div class="awb-rule-fields">'+reagentKeys.map(key=>'<label class="awb-rule-field"><span>'+escape(key.replace('_',' '))+'</span><input type="number" min="0" max="1000" step="1" data-cooking-cost="'+key+'" value="'+escape(selected.cost?.[key]??0)+'"></label>').join('')+'</div>'+
 '<label class="awb-field"><span>Effects (fixed)</span><textarea rows="3" data-cooking-field="effects">'+escape(selected.effects)+'</textarea></label></fieldset>'+
 '<label><input type="checkbox" data-cooking-field="enabled" '+(selected.enabled!==false?'checked':'')+'> Enabled</label>'+
 '<div class="awb-bottom"><button type="button" data-action="gm-cooking-duplicate-recipe">Duplicate as Custom Recipe</button><button type="button" data-action="gm-cooking-save-recipe" class="awb-primary">'+(isBundledMeal(selected)?'Save availability':'Save Recipe')+'</button></div></div>':'<p>No recipes populated yet. Refresh Meals from Module to begin.</p>')+
 '<p class="awb-muted">Check whether reference recipes can be generated from the configured buff pool.</p>'+
 '<button type="button" data-action="gm-cooking-validate">Validate sample recipe effects</button><button type="button" data-action="gm-cooking-validate-folders">Validate meal catalogue</button>'+close+
 '</section>';
}

export function cookingSetupInput(app,event){
 if(event.target.matches?.('[data-cooking-edit-id]')){app.cookingEditId=event.target.value;void app.render();return true;}
 return false;
}
export async function cookingSetupDrop(app,event){
 const zone=event.target.closest?.('[data-cooking-drop]');
 if(!zone||!game.user.isGM)return false;
 event.preventDefault();
 const raw=event.dataTransfer?.getData('text/plain')||'';
 const drag=JSON.parse(raw||'{}');
 const uuid=drag.uuid||(drag.type==='Item'&&drag.id?'Item.'+drag.id:null);
 const doc=uuid?await documentFromUuid(uuid):null;
 if(!doc)throw Error('Drop a World Item or Item compendium entry.');
 const type=zone.dataset.cookingDrop;
 if(type==='food')await addFoodSource(doc.uuid,1);
 else if(type==='ingredient')await copyCustomIngredient(doc,app.services.refreshDirectories);
 else if(type==='meal'){
  if(!app.cookingEditId)throw Error('Select a recipe before mapping an output Item.');
  await linkMealOutput(app.cookingEditId,doc.uuid);
 }else if(type==='buff'){
  const folderId=cookingConfig().buffFolderId;
  if(!folderId)throw Error('Select a Cooking Buff folder first.');
  const source=doc.toObject();delete source._id;source.folder=folderId;
  source.flags??={};source.flags[MID]??={};
  source.flags[MID].cookingBuff??={id:'buff-custom-'+foundry.utils.randomID(14),name:doc.name,description:doc.system?.description?.value||doc.name,
   rarities:MEAL_TIERS,affinities:['curative','reactive','poisonous'],power:1,weight:1};
  await Item.create(source);
 }else throw Error('Unknown Cooking drop target.');
 await app.render();
 return true;
}
export async function cookingSetupAction(app,action,target){
 if(!game.user.isGM)throw Error('GM only.');
 const root=app.element;
 if(action.startsWith('gm-cooking-refresh-')){const kind=action.slice('gm-cooking-refresh-'.length);return refreshCookingCatalogue(kind,Boolean(root.querySelector('[data-cooking-remove-custom="'+kind+'"]')?.checked),app.services.refreshDirectories);}
 if(action==='gm-cooking-save-config'){
  const cfg=cookingSettings(),capacity=Number(root.querySelector('[data-cooking-capacity]')?.value);
  if(!Number.isSafeInteger(capacity)||capacity<1||capacity>1000)throw Error('Invalid cooking facility capacity.');
  const folderVals=Object.fromEntries([...root.querySelectorAll('[data-cooking-folder]')].map(el=>[el.dataset.cookingFolder,el.value]));
  for(const [key,id] of Object.entries(folderVals))if(id&&(!game.folders?.get(id)||game.folders.get(id).type!=='Item'))throw Error('Select an Item folder.');
  await game.settings.set(MID,'cookingConfig',{...cfg,capacity,...folderVals});return;
 }
 if(action==='gm-cooking-save-food'){
  const list=foodSourceOptions().map(row=>{
   const el=[...root.querySelectorAll('[data-cooking-food-units]')].find(x=>x.dataset.cookingFoodUnits===row.uuid);
   const units=Number(el?.value??row.units);
   if(!Number.isFinite(units)||units<=0||units>100)throw Error('Food units must be positive.');
   return {...row,units};
  });
  await game.settings.set(MID,'cookingConfig',{...cookingSettings(),foodSources:list});return;
 }
 if(action==='gm-cooking-remove-food')return removeFoodSource(target.dataset.cookingUuid);
 if(action==='gm-cooking-import-general-ingredients'||action==='gm-cooking-import-wraeclast-ingredients'){
  return importCookingIngredients('all',app.services.refreshDirectories);
 }
 if(action==='gm-cooking-defaults'){
  return populateMeals();
 }
 if(action==='gm-cooking-wraeclast'){
  return populateMeals();
 }
 if(action==='gm-cooking-buffs')return 'Imported '+await populateBuffs()+' Buff Items.';
 if(action==='gm-cooking-validate-folders'){const issues=await validateMealCatalogue();if(issues.length)throw Error(issues.length+' catalogue issue(s): '+issues.slice(0,5).join('; '));return 'Meal catalogue IDs, folder placement and links are valid.';}
 if(action==='gm-cooking-duplicate-recipe'){const item=await duplicateMealRecipe(cookingCatalog().find(r=>r.id===app.cookingEditId));app.cookingEditId=item.getFlag(MID,'cookingRecipe').id;return 'Custom recipe created.';}
 if(action==='gm-cooking-validate'){
  const buffs=cookingBuffItems(),recipes=cookingCatalog().filter(r=>r.id?.startsWith('cook-')&&!r.generated);
  const problems=validateBuffCatalog(recipes,buffs);
  if(problems.length)throw Error(problems.length+' samples cannot be generated. First: '+problems[0].name+' ('+problems[0].missing.join(', ')+').');
  return recipes.length+' sample recipes pass the procedural generation eligibility and power-budget checks.';
 }
 if(action==='gm-cooking-save-recipe'){
  const current=cookingCatalog().find(r=>r.id===app.cookingEditId);
  if(!current)throw Error('Select recipe.');
  const fields=Object.fromEntries([...root.querySelectorAll('[data-cooking-field]')].map(el=>[el.dataset.cookingField,el.type==='checkbox'?el.checked:el.value]));
  if(isBundledMeal(current)){
   const updated={...current,enabled:fields.enabled};
   await game.settings.set(MID,'cookingRecipes',cookingCatalog().map(x=>x.id===current.id?updated:x));
   const item=worldItemFromUuid(current.outputUuid);if(item)await item.update({['flags.'+MID+'.cookingRecipe.enabled']:updated.enabled});
   return 'Availability saved. Duplicate as Custom to change bundled recipe details.';
  }
  const cost={};for(const el of root.querySelectorAll('[data-cooking-cost]')){const n=Number(el.value);if(!Number.isSafeInteger(n)||n<0||n>1000)throw Error('Reagent quantities must be whole numbers from 0 to 1000.');if(n)cost[el.dataset.cookingCost]=n;}
  reagentPrice(cost);const portions=Number(fields.portions),foodUnits=Number(fields.foodUnits);
  if(!MEAL_TIERS.includes(fields.tier)||!Number.isSafeInteger(portions)||portions<1||portions>100||!Number.isSafeInteger(foodUnits)||foodUnits<1||foodUnits>100)throw Error('Invalid recipe values.');
  const updated={...current,name:root.querySelector('[data-cooking-edit="name"]')?.value.trim()||current.name,
   tier:fields.tier,portions,foodUnits,cost,effects:String(fields.effects||'').slice(0,5000),enabled:fields.enabled};
  await game.settings.set(MID,'cookingRecipes',cookingCatalog().map(x=>x.id===current.id?updated:x));
  const source=worldItemFromUuid(current.outputUuid);
  if(source)await source.update({name:updated.name,img:mealIcon(updated.tier),'system.rarity':updated.tier==='exotic'?'veryRare':updated.tier==='rare'?'rare':'common','system.description.value':mealDescription(updated),effects:recipeEffects(updated,source),['flags.'+MID+'.cookingRecipe']:{...updated,outputUuid:undefined}});
  return;
 }
}
