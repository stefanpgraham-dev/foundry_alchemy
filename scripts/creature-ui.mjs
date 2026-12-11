/* Creature harvesting panels and GM mappings. Uses the same mapped herb templates
   and reagent preparation pipeline as botanical materials. */
import {CREATURE_TYPES,CATEGORIES,SIZES,defaultCreatureConfig,validateCreatureConfig,creatureBand,materialName} from './creature-engine.mjs';
const esc=x=>foundry.utils.escapeHTML(String(x??''));
const caps={tiny:'Tiny',sm:'Small',med:'Medium',lg:'Large',huge:'Huge',grg:'Gargantuan'};
const title=x=>x[0].toUpperCase()+x.slice(1);
const options=(choices,current)=>choices.map(([k,v])=>'<option value="'+esc(k)+'" '+(String(current)===String(k)?'selected':'')+'>'+esc(v)+'</option>').join('');
const snapshot=app=>app.creatureConfigDraft||structuredClone(app.services.creatureConfig());
const harvestMethods=[['tool','Intelligence (Monster Harvesting Tools)','validTool'],['med','Medicine (disadvantage)','med'],['sur','Survival (disadvantage)','sur']];
export function playerHarvestView(app){
 const tool=app.services.harvestEligibility?.(app.actor)||{},source=app.harvestSource;
 const methods=harvestMethods.filter(([, ,key])=>tool[key]);
 if(!methods.some(([id])=>id===app.harvestMethod))app.harvestMethod=methods[0]?.[0]||'tool';
 return '<section class="awb-panel"><div class="awb-panel-heading"><h2>Creature Harvesting</h2></div>'+
 '<p class="awb-muted">Target one defeated creature on your current scene, then select Use Target. The GM resolves its harvesting difficulty and material properties. One attempt per creature.</p>'+
 '<div class="awb-recipe-drop"><strong>'+esc(source?.name||'No creature selected')+'</strong><small>Target a visible defeated NPC token</small></div>'+
 '<div class="awb-recipe-toolbar"><button type="button" data-action="creature-target">Use Target</button><button type="button" data-action="creature-clear">Clear creature</button></div>'+
 '<label class="awb-field">Harvesting method<select data-creature-method '+(!methods.length?'disabled':'')+'>'+options(methods.map(([id,label])=>[id,label]),app.harvestMethod)+'</select></label>'+
 (!methods.length?'<p class="awb-alert awb-alert-warn">Carry proficient Monster Harvesting Tools, or have Medicine or Survival proficiency.</p>':'')+
 '<div class="awb-bottom"><button type="button" class="awb-primary" data-action="creature-harvest" '+(!source?.uuid||!methods.length?'disabled':'')+'>Harvest Creature</button></div></section>';
}
export function harvestView(app){
 if(!game.user.isGM)return playerHarvestView(app);
 const cfg=app.services.creatureConfig(),src=app.harvestSource||{};
 const type=app.harvestType||src.type||'monstrosity',cr=app.harvestCR??src.cr??1,size=app.harvestSize||src.size||'med';
 const band=creatureBand(cr,cfg),props=cfg.properties[type]||[];
 const can=cfg.enabledTypes[type]&&props.length>0;
 const tool=app.services.harvestEligibility?.(app.actor)||{};
 const source=src.name?'<strong>'+esc(src.name)+'</strong> · '+esc(src.uuid||''):'No linked source (GM manual harvest)';
 return '<section class="awb-panel"><div class="awb-panel-heading"><h2>Creature Harvesting</h2></div>'+
 '<p class="awb-muted">GM: drop an NPC Actor or scene Token into the box, or choose creature properties manually. One attempt per linked source; manual harvests are GM-authorised. Results are generic material Items in the shared Prepare Materials catalogue.</p>'+
 '<div class="awb-recipe-drop" data-creature-drop tabindex="0"><strong>Drop creature Actor or Token here</strong><small>'+source+'</small></div>'+
 '<div class="awb-rule-fields">'+
 '<label class="awb-field">Creature type<select data-creature-type>'+options(CREATURE_TYPES.map(t=>[t,title(t)]),type)+'</select></label>'+
 '<label class="awb-field">Challenge Rating<input type="number" data-creature-cr min="0" max="99" step="0.125" value="'+esc(cr)+'"></label>'+
 '<label class="awb-field">Size<select data-creature-size>'+options(SIZES.map(s=>[s,caps[s]]),size)+'</select></label>'+
 '<label class="awb-field">Harvesting method<select data-creature-method>'+options([['tool','Intelligence (Monster Harvesting Tools)'],['med','Medicine (disadvantage)'],['sur','Survival (disadvantage)']],app.harvestMethod||'tool')+'</select></label>'+
 '<label class="awb-field">Situational bonus<input type="number" data-creature-bonus min="-20" max="20" step="1" value="'+esc(app.harvestBonus||0)+'"></label></div>'+
 '<div class="awb-summary"><strong>DC '+esc(band.dc)+'</strong> · Max '+esc(cfg.sizeCaps[size])+' materials · Available: '+esc(props.join(' / ')||'none')+
 '<p class="awb-muted">Rarity: '+band.common+'% Common · '+band.rare+'% Rare · '+band.exotic+'% Exotic. Success: one material; +'+cfg.marginStep+' over DC: another, up to the size cap.</p></div>'+
 (tool.errors?.length?'<p class="awb-muted">'+esc(tool.errors.join(' '))+'</p>':'')+
 '<div class="awb-bottom"><button type="button" data-action="creature-clear">Clear creature</button>'+
 (src.uuid?'<button type="button" data-action="creature-reset">Reset Harvest</button>':'')+
 '<button type="button" class="awb-primary" data-action="creature-harvest" '+(!can?'disabled':'')+'>Harvest Creature</button></div></section>';
}
export function creatureInput(app,event){
 const el=event.target;if(!el?.dataset)return false;
 if(!game.user.isGM&&!el.hasAttribute('data-creature-method'))return false;
 if(el.hasAttribute('data-creature-type')){app.harvestType=el.value;return true;}
 if(el.hasAttribute('data-creature-cr')){app.harvestCR=Number(el.value);return true;}
 if(el.hasAttribute('data-creature-size')){app.harvestSize=el.value;return true;}
 if(el.hasAttribute('data-creature-method')){app.harvestMethod=el.value;return true;}
 if(el.hasAttribute('data-creature-bonus')){app.harvestBonus=Number(el.value);return true;}
 if(el.hasAttribute('data-creature-props')){
  if(!game.user.isGM)return true;
  app.creatureConfigDraft??=structuredClone(app.services.creatureConfig());
  const [type,category]=el.dataset.creatureProps.split(':');
  const list=new Set(app.creatureConfigDraft.properties[type]||[]);
  if(el.checked)list.add(category);else list.delete(category);
  app.creatureConfigDraft.properties[type]=CATEGORIES.filter(c=>list.has(c));
  return true;
 }
 if(el.hasAttribute('data-creature-cap')){
  app.creatureConfigDraft??=structuredClone(app.services.creatureConfig());
  app.creatureConfigDraft.sizeCaps[el.dataset.creatureCap]=Number(el.value);return true;
 }
 if(el.hasAttribute('data-creature-cr-param')){
  app.creatureConfigDraft??=structuredClone(app.services.creatureConfig());
  const [index,key]=el.dataset.creatureCrParam.split(':');
  app.creatureConfigDraft.crBands[Number(index)][key]=Number(el.value);return true;
 }
 if(el.hasAttribute('data-creature-step')){
  app.creatureConfigDraft??=structuredClone(app.services.creatureConfig());
  app.creatureConfigDraft.marginStep=Number(el.value);return true;
 }
 if(el.hasAttribute('data-creature-enabled')){
  app.creatureConfigDraft??=structuredClone(app.services.creatureConfig());
  app.creatureConfigDraft.enabledTypes[el.dataset.creatureEnabled]=Boolean(el.checked);return true;
 }
 return false;
}
export function creatureSetupView(app){
 const c=snapshot(app);
 const expanded=id=>(app.ruleSectionsDraft||app.services.ruleSections?.()||{})[id]===true?' open':'';
 const mapped=app.services.herbs.filter(h=>h.materialType).length;
 const types=CREATURE_TYPES.map(type=>'<div class="awb-mapping-card"><label class="awb-gathering-switch"><strong>'+title(type)+'</strong><input type="checkbox" data-creature-enabled="'+type+'" '+(c.enabledTypes[type]?'checked':'')+'></label>'+
 '<div class="awb-rule-fields">'+CATEGORIES.map(category=>'<label><input type="checkbox" data-creature-props="'+type+':'+category+'" '+(c.properties[type]?.includes(category)?'checked':'')+'> '+title(category)+'</label>').join('')+'</div></div>').join('');
 const sizes=SIZES.map(size=>'<label class="awb-rule-field">'+caps[size]+' max <input type="number" min="1" max="50" data-creature-cap="'+size+'" value="'+c.sizeCaps[size]+'"></label>').join('');
 const bands=c.crBands.map((b,i)=>'<div class="awb-rule-tier"><strong>CR '+b.min+'–'+b.max+'</strong>'+
 '<label>DC <input type="number" min="1" max="40" data-creature-cr-param="'+i+':dc" value="'+b.dc+'"></label>'+
 ['common','rare','exotic'].map(k=>'<label>'+title(k)+' % <input type="number" min="0" max="100" data-creature-cr-param="'+i+':'+k+'" value="'+b[k]+'"></label>').join('')+'</div>').join('');
 return '<section class="awb-panel"><h3>Creature Harvesting Rules &amp; Materials</h3>'+
 '<p class="awb-muted">Assign reagent properties by broad creature type; all creatures of that type produce one generic tissue Item. Templates use the creature material source folder above (legacy herb-folder mappings remain supported). All nine shared reagent templates must be mapped before generation.</p>'+
 '<p><strong>'+mapped+'</strong> creature material templates currently recognised in the shared source catalogue.</p>'+
 '<details class="awb-config-rollup" data-rule-section="creature-types"'+expanded('creature-types')+'><summary data-rule-toggle="creature-types">Creature-type mapping · '+CREATURE_TYPES.length+' types</summary><div class="awb-config-body"><div class="awb-mapping-list">'+types+'</div></div></details>'+
 '<details class="awb-config-rollup" data-rule-section="creature-yields"'+expanded('creature-yields')+'><summary data-rule-toggle="creature-yields">Size &amp; Yield · +'+c.marginStep+' per unit</summary><div class="awb-config-body"><div class="awb-rule-fields">'+sizes+'</div>'+
 '<label class="awb-rule-field">Roll margin for next unit <input type="number" data-creature-step min="1" max="20" value="'+c.marginStep+'"></label></div></details>'+
 '<details class="awb-config-rollup" data-rule-section="creature-rarity"'+expanded('creature-rarity')+'><summary data-rule-toggle="creature-rarity">CR &amp; Rarity · '+c.crBands.length+' bands</summary><div class="awb-config-body"><p class="awb-muted">Probabilities must total 100% for each row.</p><div class="awb-mapping-list">'+bands+'</div></div></details>'+
 '<details class="awb-config-rollup" data-rule-section="creature-materials"'+expanded('creature-materials')+'><summary data-rule-toggle="creature-materials">Material Generation</summary><div class="awb-config-body"><p>Generates generic creature tissue Items in the configured source folder. World Items and compendium sources remain usable for preparation.</p>'+
 '<label><input type="checkbox" data-creature-remove-custom> Remove custom items from directory</label><button type="button" data-action="gm-creature-templates">Refresh from Module</button></div></details>'+
 '<div class="awb-bottom">'+
 '<button type="button" class="awb-primary" data-action="gm-creature-save">Save Creature Rules</button></div></section>';
}
export async function creatureAction(app,action){
 if(action.startsWith('gm-creature-')&&!game.user.isGM)throw Error('GM only.');
 if(action==='creature-target'){
  const targets=Array.from(game.user.targets||[]);
  if(targets.length!==1)throw Error('Target exactly one defeated creature on the scene.');
  const token=targets[0],doc=token.document;
  if(!doc?.uuid||doc.hidden||token.visible===false)throw Error('Target a visible creature on the scene.');
  app.harvestSource={uuid:doc.uuid,name:doc.name||token.name||'Targeted creature'};
  return true;
 }
 if(action==='creature-clear'){app.harvestSource=null;app.harvestType='monstrosity';app.harvestCR=1;app.harvestSize='med';return true;}
 if(action==='creature-reset'){
  if(!game.user.isGM)throw Error('GM only.');
  app.notice={text:await app.services.submit({mode:'creatureReset',actorId:app.actor.id,sourceUuid:app.harvestSource?.uuid}),kind:'good'};return true;
 }
 if(action==='creature-harvest'){
  if(!game.user.isGM){
   if(!app.harvestSource?.uuid)throw Error('Select a defeated target first.');
   app.notice={text:await app.services.submit({mode:'creatureHarvest',actorId:app.actor.id,sourceUuid:app.harvestSource.uuid,method:app.harvestMethod||'tool'}),kind:'good'};
   app.harvestSource=null;return true;
  }
  const p={mode:'creatureHarvest',actorId:app.actor.id,sourceUuid:app.harvestSource?.uuid||null,
   type:app.harvestType||app.harvestSource?.type||'monstrosity',cr:app.harvestCR??app.harvestSource?.cr??1,
   size:app.harvestSize||app.harvestSource?.size||'med',method:app.harvestMethod||'tool',bonus:app.harvestBonus||0};
  app.notice={text:await app.services.submit(p),kind:'good'};return true;
 }
 if(action==='gm-creature-save'){
  await app.services.saveCreatureConfig(validateCreatureConfig(snapshot(app)));
  app.creatureConfigDraft=null;app.notice={text:'Creature harvesting rules saved.',kind:'good'};return true;
 }
 if(action==='gm-creature-templates'){
  if(app.creatureConfigDraft)await app.services.saveCreatureConfig(validateCreatureConfig(snapshot(app)));
  app.creatureConfigDraft=null;
  app.notice={text:await app.services.createCreatureTemplates(Boolean(app.element.querySelector('[data-creature-remove-custom]')?.checked)),kind:'good'};return true;
 }
 return false;
}
export async function creatureDrop(app,event){
 const zone=event.target.closest?.('[data-creature-drop]');
 if(!zone||!game.user.isGM)return false;
 event.preventDefault();
 const payload=JSON.parse(event.dataTransfer.getData('text/plain')||'{}');
 const uuid=payload.uuid||(payload.type==='Actor'&&payload.id?'Actor.'+payload.id:null);
 const doc=uuid?await fromUuid(uuid):null;
 const actor=doc?.documentName==='Actor'?doc:doc?.actor;
 if(!actor||actor.documentName!=='Actor'||actor.type!=='npc')throw Error('Drop an NPC Actor or NPC Token.');
 const source=doc?.documentName==='Token'?doc:actor;
 const type=String(actor.system?.details?.type?.value||actor.system?.details?.type||'').toLowerCase();
 const rawCr=actor.system?.details?.cr??actor.system?.details?.challengeRating??0;
 const cr=Number(rawCr)||0;
 const size=actor.system?.traits?.size||actor.system?.details?.size||'med';
 app.harvestSource={uuid:source.uuid,name:actor.name,type,cr,size};
 app.harvestType=CREATURE_TYPES.includes(type)?type:'monstrosity';
 app.harvestCR=cr;app.harvestSize=SIZES.includes(size)?size:'med';
 await app.render();return true;
}
