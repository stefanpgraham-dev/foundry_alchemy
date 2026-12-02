import {DRINKS,TIERS,CATEGORIES,selectEffect,valueFor,identifyDC,reduceTier,saveModifier,validatedSelections,doseCount} from './drink-engine.mjs';
import {findMatchedInventory,applyInventory} from './inventory.mjs';
const MID='alchemy-workbench';
const esc=v=>foundry.utils.escapeHTML(String(v??''));
export const brewingEnabled=()=>game.settings.get(MID,'drinkBrewingEnabled')!==false;
const die=async formula=>(await new Roll(formula).evaluate()).total; // No chat message; Dice So Nice never sees these.
const tierFor=key=>key.split('_')[0];
const categoryFor=key=>key.split('_')[1];
const brewerTool=item=>item?.type==='tool' && /brewer.?s?.?supplies|brewing.?supplies|brewer.?s?.?kit/i.test(item.name||'');
const proficiency=actor=>{
 const data=actor?.system?.tools?.brew||actor?.system?.tools?.brewer||{};
 const value=data.prof?.multiplier??data.prof?.value??data.value??data.proficiency??0;
 return Number(value) || (data.prof?.hasProficiency?1:0);
};
export function brewerEligibility(actor){
 const item=[...(actor?.items||[])].find(x=>brewerTool(x)&&Number(x.system?.quantity??1)>0);
 const multiplier=proficiency(actor);
 const errors=[];
 if(!item)errors.push('A carried Brewer’s Supplies tool is required.');
 if(multiplier<1)errors.push('Proficiency with Brewer’s Supplies is required.');
 if(typeof actor?.rollToolCheck!=='function')errors.push('D&D 5e native tool checks are required.');
 return {ok:errors.length===0,errors,item,multiplier};
}
function actorReagents(actor,mappings){return findMatchedInventory(actor,mappings);}
export function drinkView(app){
 const counts={};for(const row of actorReagents(app.actor,app.services.mappings()))counts[row.key]=(counts[row.key]||0)+row.quantity;
 const elig=brewerEligibility(app.actor),selected=app.drinkSelections||{};
 for(const category of CATEGORIES){
  const row=selected[category];if(!row?.tier)continue;
  const available=counts[row.tier+'_'+category]||0;
  if(!available){delete selected[category];continue;}
  row.quantity=Math.max(1,Math.min(2,available,Number(row.quantity)||1));
 }
 const hasReagents=CATEGORIES.some(category=>selected[category]?.tier);
 const kinds=Object.entries(DRINKS).map(([id,d])=>'<option value="'+id+'" '+(app.drinkKind===id?'selected':'')+'>'+d.label+' · '+d.hours+' hours · CON DC '+d.dc+'</option>').join('');
 const doseItems=[...(app.actor?.items||[])].filter(item=>item.getFlag?.(MID,'drink') && Number(item.system?.uses?.spent||0)<Number(item.system?.uses?.max||0));
 const doses=doseItems.length?'<h3>Ready to drink</h3><div class="awb-mapping-list">'+doseItems.map(item=>'<div class="awb-mapping-card"><strong>'+esc(item.name)+'</strong><small>'+esc(Number(item.system.uses.max)-Number(item.system.uses.spent||0))+' doses left</small><button type="button" data-action="drink-dose" data-drink-item="'+esc(item.id)+'">Drink Dose</button></div>').join('')+'</div>':'';
 const rows=CATEGORIES.map(category=>{
  const choice=selected[category]||{tier:'',quantity:1,boost:'positive'};
  const opts='<option value="">No '+category+' reagent</option>'+TIERS.map(tier=>{
   const key=tier+'_'+category,qty=counts[key]||0;
   return '<option value="'+tier+'" '+(choice.tier===tier?'selected':'')+' '+(qty?'':'disabled')+'>'+tier+' · '+qty+' available</option>';
  }).join('');
  return '<div class="awb-mapping-card"><strong>'+esc(category[0].toUpperCase()+category.slice(1))+'</strong>'+
   '<label class="awb-field">Reagent tier<select data-drink-tier="'+category+'">'+opts+'</select></label>'+
   '<label class="awb-field">Quantity<select data-drink-qty="'+category+'">'+[1,2].map(n=>'<option value="'+n+'" '+(Number(choice.quantity)===n?'selected':'')+' '+(choice.tier&&(counts[choice.tier+'_'+category]||0)<n?'disabled':'')+'>'+n+(n===2?' (duplicate)':'')+'</option>').join('')+'</select></label>'+
   (Number(choice.quantity)===2?'<label class="awb-field">Duplicate advantage<select data-drink-boost="'+category+'"><option value="positive" '+(choice.boost==='positive'?'selected':'')+'>Positive effect</option><option value="negative" '+(choice.boost==='negative'?'selected':'')+'>Negative effect</option></select></label>':'')+
   '</div>';
 }).join('');
 return '<section class="awb-panel"><div class="awb-panel-heading"><h2>Brew Drinks</h2></div>'+
  '<p class="awb-muted">One reagent category per colour, optionally doubled at the same tier. Drawback severity, effect-table and dose rolls are silent. Only the main Brewer’s Supplies DC check appears in chat.</p>'+
  '<label class="awb-field">Drink type<select data-drink-kind>'+kinds+'</select></label>'+
  '<div class="awb-mapping-list">'+rows+'</div>'+doses+
  (!elig.ok?'<p class="awb-alert awb-alert-warn">'+esc(elig.errors.join(' '))+'</p>':'')+
  '<div class="awb-bottom"><small>'+esc(elig.ok?'Intelligence (Brewer’s Supplies), '+(elig.multiplier===2?'expertise':'proficient'):'Brewer’s Supplies required')+'</small>'+
  '<button type="button" class="awb-primary" data-action="drink-brew" '+(elig.ok&&hasReagents?'':'disabled')+'>Brew Drink</button></div></section>';
}
export function drinkInput(app,event){
 const el=event.target;if(el.matches?.('[data-drink-kind]')){app.drinkKind=el.value;return true;}
 const category=el.dataset?.drinkTier||el.dataset?.drinkQty||el.dataset?.drinkBoost;
 if(!category)return false;
 app.drinkSelections??={};
 const row=app.drinkSelections[category]||{tier:'',quantity:1,boost:'positive'};
 if(el.dataset.drinkTier){row.tier=el.value;row.quantity=1;row.boost='positive';}
 else if(el.dataset.drinkQty)row.quantity=Number(el.value);
 else row.boost=el.value;
 app.drinkSelections[category]=row;
 if(el.dataset.drinkTier||el.dataset.drinkQty)void app.render();
 return true;
}
export async function drinkDoseAction(app,itemId){
 const item=app.actor.items.get(String(itemId||''));
 if(!item?.getFlag?.(MID,'drink'))throw Error('Select a brewed drink in the actor inventory.');
 const result=await app.services.submit({mode:'drinkDose',actorId:app.actor.id,itemId:item.id});
 app.notice={text:result||'Dose consumed.',kind:'good'};
}
export async function drinkAction(app){
 const selections=CATEGORIES.flatMap(category=>{
  const row=app.drinkSelections?.[category];return row?.tier?[{category,tier:row.tier,quantity:Number(row.quantity)||1,boost:row.boost}]:[];
 });
 validatedSelections(selections);
 const drink=DRINKS[app.drinkKind||'ale'];
 const ok=await foundry.applications.api.DialogV2.confirm({
  window:{title:'Brew '+drink.label},
  content:'<p>Consume the selected reagents and make an Intelligence (Brewer’s Supplies) check?</p><p>Brewing time: '+drink.hours+' hours. The module tracks the result; the GM tracks elapsed time.</p>',
  yes:{label:'Roll & Brew'},no:{label:'Cancel'},rejectClose:false
 });
 if(!ok)return;
 const result=await app.services.submit({mode:'drinkBrew',actorId:app.actor.id,drinkKind:app.drinkKind||'ale',selections});
 app.notice={text:result||'Drink brewed.',kind:'good'};
}
/** Resolve ingredient allocations on the GM, never from user-supplied Item IDs. */
function consumePlan(actor,mappings,selections){
 const rows=actorReagents(actor,mappings),consume=[];
 for(const selection of selections){
  const key=selection.tier+'_'+selection.category;
  let needed=selection.quantity;
  for(const item of rows.filter(x=>x.key===key)){
   if(!needed)break;const amount=Math.min(needed,item.quantity);
   consume.push({id:item.id,quantity:amount});needed-=amount;
  }
  if(needed)throw Error('Insufficient mapped '+key+' reagent.');
 }
 return consume;
}
async function toolCheck(actor,item,dc,{silent=false,tag='Brewing'}={}){
 const result=await actor.rollToolCheck({tool:actor.system.tools?.brew?'brew':'brewer',ability:'int',item,target:dc},
  {configure:false},{create:!silent,data:{flavor:'Alchemy · '+tag+' · Intelligence (Brewer’s Supplies) · DC '+dc}});
 const roll=Array.isArray(result)?result[0]:result?.rolls?.[0]||result;
 if(!Number.isFinite(Number(roll?.total)))throw Error('Brewer’s Supplies check cancelled.');
 return Number(roll.total);
}
const DRINK_ICONS=Object.freeze({
 moonshine:'icons/consumables/drinks/alcohol-jug-spirits-brown.webp',
 spirits:'icons/consumables/drinks/alcohol-spirits-bottle-blue.webp',
 ale:'icons/consumables/drinks/alcohol-beer-stein-wooden-brown.webp',
 mead:'icons/consumables/drinks/alcohol-beer-mug-yellow.webp',
 wine:'icons/consumables/drinks/wine-amphora-clay-blue.webp'
});
const describe=(entry,tier,field)=>entry[field].replace(/X/g,valueFor(entry,tier));
export function drinkItemDescription(drink,kind,brewer,selections,effects,quality,doses){
 const saveDC=Math.max(1,drink.dc+saveModifier(Number(quality)));
 const reagents=selections.map(row=>row.quantity+' × '+row.tier+' '+row.category+' reagent'+(row.quantity===1?'':'s')).join(', ');
 const benefits=effects.map(e=>'<li>'+esc(describe(e.positive,e.tier,'positive'))+'</li>').join('');
 const drawbacks=effects.map(e=>'<li>'+esc(describe(e.negative,e.negativeTier,'negative'))+'</li>').join('');
 return '<p>This '+esc(drink.label)+' has been brewed by <strong>'+esc(brewer)+'</strong> with the following reagents: '+esc(reagents)+'.</p>'+
 '<p>When you consume a dose of this '+esc(drink.label)+', you gain the following benefits (with durations as stated):</p><ul>'+benefits+'</ul>'+
 '<p>You must also succeed on a <strong>DC '+saveDC+' Constitution saving throw</strong> or suffer the following side effects (with durations as stated):</p><ul>'+drawbacks+'</ul>'+
 '<p>'+esc(doses)+' doses brewed. One Constitution saving throw is made when each dose is consumed; a failure applies all listed side effects. Variable effect dice are rolled at consumption.</p>';
}
function itemSnapshot(drink,kind,doses,effects,quality,brewer,selections){
 const description=drinkItemDescription(drink,kind,brewer,selections,effects,quality,doses);
 return {name:'Brewed '+drink.label,type:'consumable',img:DRINK_ICONS[kind],
  system:{
   quantity:1,description:{value:description},uses:{spent:0,max:String(doses),recovery:[]},
   activities:{awDrinkDose00001:{
     type:'utility',name:'Drink Dose',
     activation:{type:'action',value:1},
     consumption:{targets:[]},
     description:{chatFlavor:'Drink one serving; effect resolution uses the Alchemy Workbench.'}
   }}
  },
  flags:{[MID]:{drink:{kind,quality,doses,effects,brewer,reagents:selections,version:2}}}};
}
export async function performDrinkBrew(actor,p,mappings){
 if(!brewingEnabled())throw Error('Drink brewing is disabled in GM Setup.');
 const choice=brewerEligibility(actor);if(!choice.ok)throw Error(choice.errors.join(' '));
 const drink=DRINKS[p.drinkKind];if(!drink)throw Error('Invalid drink type.');
 const selections=validatedSelections(p.selections);
 const consume=consumePlan(actor,mappings,selections);
 // The quality check is visible; each drawback reduction check and all table/dose dice are silent.
 const quality=await toolCheck(actor,choice.item,identifyDC(selections.reduce((a,b)=>TIERS.indexOf(a.tier)>TIERS.indexOf(b.tier)?a:b).tier),{tag:'Brew '+drink.label});
 const effects=[];
 for(const row of selections){
  const formula=Number(row.quantity)===2?'2d20kh1':'1d20';
  const pos=selectEffect(row.category,await die(row.boost==='positive'?formula:'1d20'));
  const neg=selectEffect(row.category,await die(row.boost==='negative'?formula:'1d20'));
  // A separate silent Brewer's Supplies check reduces drawback severity.
  // This check never conceals an effect and is not a consumer CON save.
  const severityDC=identifyDC(row.tier);
  const severityRoll=await toolCheck(actor,choice.item,severityDC,{silent:true,tag:'Reduce '+row.category+' drawback'});
  const negativeTier=severityRoll>=severityDC+5?reduceTier(row.tier):row.tier;
  effects.push({category:row.category,tier:row.tier,negativeTier,positive:pos,negative:neg,identified:true});
 }
 // One d5 per proficiency point, including expertise as doubled proficiency bonus.
 const points=Math.max(1,Math.floor(Number(actor.system?.attributes?.prof||2)*choice.multiplier));
 const rolls=await Promise.all(Array.from({length:Math.min(24,points)},()=>die('1d5')));
 const doses=doseCount(rolls);
 const data=itemSnapshot(drink,p.drinkKind,doses,effects,quality,actor.name,selections);
 await applyInventory(actor,consume,[{kind:'potion',id:'drink-'+foundry.utils.randomID(),name:data.name,quantity:1,snapshot:data}],mappings);
 await ChatMessage.create({speaker:ChatMessage.getSpeaker({actor}),content:'<p><strong>'+esc(data.name)+'</strong> brewed: '+doses+' doses ('+drink.hours+' hours). Properties have been recorded on the consumable.</p>'});
 return data.name+' · '+doses+' doses';
}

/* Only effects with well-defined native mechanics are applied automatically.
   Complex triggers (on attacks, speech, concentration, ongoing damage, haste,
   spell-slot arbitration) are deliberately left for the GM rather than applying
   incorrect always-on bonuses. */
function seconds(value,kind){
 if(kind==='haste')return Math.max(6,Number(value)*6);
 if(value==='1 minute'||value==='1 minutes')return 60;
 if(value==='1 hour')return 3600;
 if(value==='8 hours')return 28800;
 return 60;
}
async function activeEffect(actor,title,changes,time,statuses=[]){
 await actor.createEmbeddedDocuments('ActiveEffect',[{
  name:title,img:'icons/consumables/drinks/alcohol-beer-mug-yellow.webp',
  origin:actor.uuid,disabled:false,transfer:false,changes,
  duration:{seconds:time,startTime:game.time.worldTime},
  ...(statuses.length?{statuses}:{}),
  flags:{[MID]:{drinkEffect:true}}
 }]);
}
async function applyDrinkResult(actor,effect,positive,val){
 const kind=effect.kind;
 const n=Number(val);
 const text=positive?'Benefit':'Drawback';
 const title='Brewed drink · '+text+' · '+kind;
 const duration=seconds(val,kind);
 const change=(key,value,mode=2)=>({key,mode,value:String(value),priority:20});
 const mood=positive?1:-1;
 // Straightforward immediate HP results and temp HP: no separate chat dice.
 if(['heal','temp'].includes(kind)&&Number.isFinite(n)){
  const hp=actor.system?.attributes?.hp||{};
  if(kind==='heal'){
   const next=Math.max(0,Math.min(Number(hp.max||0),Number(hp.value||0)+n*mood));
   await actor.update({'system.attributes.hp.value':next});return true;
  }
  if(positive){await actor.update({'system.attributes.hp.temp':Math.max(Number(hp.temp||0),n)});return true;}
  await actor.update({'system.attributes.hp.value':Math.max(0,Number(hp.value||0)-n)});return true;
 }
 if(kind==='speed'){
  await activeEffect(actor,title,[change('system.attributes.movement.walk',10*mood)],duration);return true;
 }
 if(kind==='ac'){
  await activeEffect(actor,title,[change('system.attributes.ac.bonus',mood)],duration);return true;
 }
 // Conditions are native D&D 5e ActiveEffect statuses. Positive versions end
 // the existing condition; full immunity is still descriptive/GM-managed.
 const conditions={frightened:'frightened',charmed:'charmed',poisoned:'poisoned',paralyzed:'paralyzed',sight:'blinded'};
 const status=conditions[kind];
 if(status){
  if(positive){
   if(kind==='sight')return false;
   const afflicted=[...actor.effects].filter(e=>e.statuses?.has?.(status));
   if(afflicted.length)await actor.deleteEmbeddedDocuments('ActiveEffect',afflicted.map(e=>e.id));
   return false; // Permanent immunity is NOT applied automatically.
  }
  await activeEffect(actor,title,[],duration,[status]);return true;
 }
 if(kind==='poison-resistance'&&!positive){
  await activeEffect(actor,title,[],duration,['poisoned']);return true;
 }
 const mids={
  'physical-saves':['str','dex','con'].map(k=>'flags.midi-qol.'+(positive?'advantage':'disadvantage')+'.ability.save.'+k),
  'mental-saves':['int','wis','cha'].map(k=>'flags.midi-qol.'+(positive?'advantage':'disadvantage')+'.ability.save.'+k),
  'physical-checks':['str','dex','con'].map(k=>'flags.midi-qol.'+(positive?'advantage':'disadvantage')+'.ability.check.'+k),
  'mental-checks':['int','wis'].map(k=>'flags.midi-qol.'+(positive?'advantage':'disadvantage')+'.ability.check.'+k),
  initiative:['flags.midi-qol.'+(positive?'advantage':'disadvantage')+'.ability.check.init'],
  intimidation:['flags.midi-qol.'+(positive?'advantage':'disadvantage')+'.skill.itm'],
  social:['flags.midi-qol.'+(positive?'advantage':'disadvantage')+'.skill.prs','flags.midi-qol.'+(positive?'advantage':'disadvantage')+'.skill.dec']
 };
 if(mids[kind]?.length && game.modules.get('midi-qol')?.active){
  await activeEffect(actor,title,mids[kind].map(k=>change(k,1,5)),duration);return true;
 }
 return false;
}

export async function performDrinkDose(actor,item){
 const data=item?.getFlag?.(MID,'drink');if(!data)throw Error('Not a brewed drink.');
 const current=Number(item.system?.uses?.spent||0),max=Number(item.system?.uses?.max||data.doses);
 if(current>=max)throw Error('This drink is empty.');
 if(typeof actor?.rollSavingThrow!=='function')throw Error('Native Constitution saving throws are unavailable.');
 const type=DRINKS[data.kind];if(!type)throw Error('Unrecognised drink type.');
 // Reserve a charge before resolution: failure must not allow duplicate consumption.
 await item.update({'system.uses.spent':current+1});
 const total=Number(data.quality);
 const saveDC=Math.max(1,type.dc+saveModifier(total));
 // Exactly one visible Constitution saving throw is made per consumed dose.
 const rolls=await actor.rollSavingThrow({ability:'con',target:saveDC},{configure:false},
  {create:true,data:{flavor:'Brewed '+type.label+' · resist side effects · DC '+saveDC}});
 const check=Array.isArray(rolls)?rolls[0]:rolls?.rolls?.[0]||rolls;
 if(!Number.isFinite(Number(check?.total)))throw Error('Constitution saving throw cancelled.');
 const failed=Number(check.total)<saveDC;
 const reports=[];
 for(const effect of data.effects){
  const positive=effect.positive,negative=effect.negative;
  const pv=valueFor(positive,effect.tier);
  const resolve=async v=>/^\d+d\d+$/.test(v)?String(await die(v)):v;
  const posVal=await resolve(pv);
  const benefitAuto=await applyDrinkResult(actor,positive,true,posVal).catch(error=>{console.warn(MID+': drink benefit requires GM resolution',error);return false;});
  reports.push('Benefit: '+positive.positive.replace('X',posVal)+(benefitAuto?' (applied)':' (GM resolution where required)'));
  if(failed){
   const nv=valueFor(negative,effect.negativeTier);
   const negVal=await resolve(nv);
   const drawbackAuto=await applyDrinkResult(actor,negative,false,negVal).catch(error=>{console.warn(MID+': drink drawback requires GM resolution',error);return false;});
   reports.push('Drawback: '+negative.negative.replace('X',negVal)+(drawbackAuto?' (applied)':' (GM resolution where required)'));
  }
 }
 if(!failed)reports.push('Constitution save succeeded; no side effects.');
 await ChatMessage.create({speaker:ChatMessage.getSpeaker({actor}),
  content:'<h3>'+esc(type.label)+' · drink consumed</h3><p>'+reports.map(esc).join('</p><p>')+'</p>'});
 return type.label+' dose consumed ('+(max-current-1)+' remaining).';
}
