/* GM rules editor — the complete world brewing policy, with validated save/reset. */
import {defaultRules,validateRules,rulesClone} from './rules.mjs';
import {defaultCreatureConfig} from './creature-engine.mjs';
const esc=value=>foundry.utils.escapeHTML(String(value??''));
const tiers=['common','rare','exotic'];
const opt=(value,text,selected)=>'<option value="'+value+'" '+(String(value)===String(selected)?'selected':'')+'>'+text+'</option>';
const dice=[4,6,8,10,12,20,40];
const numbers=(field,value,{min=0,max=100,step=1}={})=>
 '<input type="number" data-rule-field="'+field+'" min="'+min+'" max="'+max+'" step="'+step+'" value="'+esc(value)+'" inputmode="decimal">';
const selects=(field,value,options)=>
 '<select data-rule-field="'+field+'">'+options.map(([v,label])=>opt(v,label,value)).join('')+'</select>';
const field=(name,helper,control)=>'<label class="awb-rule-field"><span><strong>'+name+'</strong><small>'+helper+'</small></span>'+control+'</label>';
/** Only major rule groups collapse; their subheadings remain ordinary content.
 * Client-scoped category state is preserved without discarding unsaved edits. */
const sheet=(app,id,heading,intro,content)=>{
 const state=app.ruleSectionsDraft||app.services.ruleSections?.()||{};
 const open=state[id]===true?' open':'';
 return '<details class="awb-config-rollup" data-rule-section="'+esc(id)+'" data-rule-subsection="'+esc(id)+'"'+open+'>'+
 '<summary data-rule-toggle="'+esc(id)+'"><i class="fas fa-chevron-right" aria-hidden="true"></i> '+esc(heading)+'</summary>'+
 '<div class="awb-config-body"><p class="awb-muted">'+intro+'</p>'+content+'</div></details>';
};
const category=(app,id,heading,content)=>{
 const state=app.ruleSectionsDraft||app.services.ruleSections?.()||{};
 const open=state[id]===false?'':' open';
 return '<details class="awb-rule-category awb-rule-section" data-rule-section="'+id+'"'+open+'>'+
  '<summary data-rule-toggle="'+id+'"><i class="fas fa-chevron-right" aria-hidden="true"></i>'+
  '<strong>'+esc(heading)+'</strong></summary>'+
  '<div class="awb-rule-content">'+content+'</div></details>';
};
function ensure(app){
 if(!app.rulesDraft)app.rulesDraft=rulesClone(app.services.rules());
 return app.rulesDraft;
}
export function rulesView(app,scope='potions'){
 const r=ensure(app),base=defaultRules(),showGather=app.services.gatheringEnabled?.()!==false,showDrinks=app.services.brewingEnabled?.()!==false,showCreature=app.services.creatureEnabled?.()!==false;
 const tierTable=tiers.map(tier=>
  '<div class="awb-rule-tier"><strong>'+tier[0].toUpperCase()+tier.slice(1)+'</strong>'+
  numbers('dc.'+tier,r.dc[tier],{min:1,max:40})+
  numbers('hours.'+tier,r.hours[tier],{min:.25,max:72,step:.25})+'</div>').join('');
 const discovery=sheet(app,'herb-discovery','Discovery & Nature Checks',
  'First locate a source-linked herb with Intelligence (Nature). A general search unlocks Common at the biome DC, Rare at DC +5, and Exotic at DC +10; targeted searches increase the DC.',
  '<div class="awb-rule-fields">'+
  field('Base Nature discovery DC','Default 15; individual biomes can override this under Gathering.',numbers('gathering.findDC',r.gathering.findDC,{min:1,max:40}))+
  field('Rare discovery margin','Default DC +5 above biome Nature DC.',numbers('gathering.rareMargin',r.gathering.rareMargin,{min:1,max:20}))+
  field('Exotic discovery margin','Default DC +10 above biome Nature DC.',numbers('gathering.exoticMargin',r.gathering.exoticMargin,{min:2,max:30}))+
  '</div>'+
  '<h4>Targeted Nature search bonuses</h4><p class="awb-muted">Looking for a specific herb uses biome Nature DC plus the bonus for its rarity. It does not roll a random herb.</p>'+
  '<div class="awb-rule-fields">'+
  tiers.map(t=>field(t[0].toUpperCase()+t.slice(1)+' specific search bonus',
   'Added to the current biome DC.',numbers('gathering.specificBonus.'+t,r.gathering.specificBonus[t],{min:0,max:30}))).join('')+
  '</div>');
 const harvest=sheet(app,'herb-harvest','Harvesting & Rarity DCs',
  'After a successful Nature discovery, gather the found herb with Wisdom (Herbalism Kit) or Intelligence (Nature) at disadvantage. The find grants one harvest attempt.',
  '<div class="awb-rule-fields">'+
  tiers.map(t=>field(t[0].toUpperCase()+t.slice(1)+' gathering DC',
   'Used only after successfully finding that herb.',numbers('gathering.gatherDC.'+t,r.gathering.gatherDC[t],{min:1,max:40}))).join('')+
  field('Second yield at DC +','Default +5.',numbers('gathering.plusFive',r.gathering.plusFive,{min:1,max:20}))+
  field('Herbs at second threshold','Default 2 of the found herb.',numbers('gathering.yield2',r.gathering.yield2,{min:1,max:10}))+
  field('Third yield at DC +','Default +10.',numbers('gathering.plusTen',r.gathering.plusTen,{min:2,max:30}))+
  field('Herbs at third threshold','Default 3 of the found herb.',numbers('gathering.yield3',r.gathering.yield3,{min:1,max:10}))+
  '</div>');
 const biomeSetup=sheet(app,'herb-biomes','Biome Configuration',
  'Adjust Nature discovery DCs and the weighting of herbs within each rarity and biome on the Gathering setup tab.',
  '<p class="awb-muted">Herb sources are configured in Directories and remain available to Prepare Herbs regardless of whether gathering is enabled.</p>'+
  '<button type="button" data-gm-kind="gathering">Open biome gathering setup</button>');
 const critical=sheet(app,'potion-critical','Critical Success',
  'A natural d20 at or above the threshold triggers independent Alchemist’s Supplies follow-up checks. Each successful check can grant bonus potions.',
  '<div class="awb-rule-fields">'+
  field('Natural d20 threshold','20 is the existing rule; 19 grants criticals on 19–20.',numbers('critical.naturalThreshold',r.critical.naturalThreshold,{min:2,max:20}))+
  field('Follow-up checks','0–2 independent native tool checks, not advantage.',numbers('critical.followUps',r.critical.followUps,{min:0,max:2}))+
  field('Bonus die','1d40 is simulated with a d10 and d4 for Dice So Nice.',selects('critical.dieSides',r.critical.dieSides,dice.map(x=>[x,'d'+x])))+
  field('Dice on one passed check','Default 1 bonus die.',numbers('critical.onePassDice',r.critical.onePassDice,{min:0,max:4}))+
  field('Dice on two passed checks','Default 2 bonus dice.',numbers('critical.twoPassDice',r.critical.twoPassDice,{min:0,max:4}))+
  field('Bonus percentage per die point','Default 10%; integer extra potions plus d100 for remainder.',numbers('critical.percentPerPoint',r.critical.percentPerPoint,{min:1,max:25}))+
  '</div>');
 const failure=sheet(app,'potion-failure','Failed Brewing',
  'After an unsuccessful first check, the system makes independent follow-up checks. The outcome depends on how many pass.',
  '<div class="awb-rule-fields">'+
  field('Follow-up checks','0–2 rolls. Zero passes uses the fixed yield setting below.',numbers('failure.followUps',r.failure.followUps,{min:0,max:2}))+
  field('Yield if no checks pass','0% consumes reagents and awards nothing (existing rule); otherwise roll d100 for fractional yield.',numbers('failure.zeroPassPercent',r.failure.zeroPassPercent,{min:0,max:100}))+
  field('Partial yield die','Existing rule is 1d8 × 10%.',selects('failure.partialDieSides',r.failure.partialDieSides,dice.map(x=>[x,'d'+x])))+
  field('Yield percentage per die point','Applied when exactly one follow-up succeeds or immediate completion is chosen.',numbers('failure.partialPercentPerPoint',r.failure.partialPercentPerPoint,{min:1,max:25}))+
  field('Two-pass outcome','Choose whether the player decides, or enforce one resolution for the world.',
   selects('failure.twoPassMode',r.failure.twoPassMode,[['choice','Player chooses'],['extra','Full yield after extra time'],['immediate','Immediate partial yield']]))+
  field('Additional time for full yield','Percent of the original brewing time; default +50%.',numbers('failure.extraTimePercent',r.failure.extraTimePercent,{min:0,max:300}))+
  '</div>');
 const brewing=sheet(app,'potion-difficulty','Difficulty & Brewing Time',
  'The highest ingredient tier selects this DC and duration. Individual recipes can override either.',
  '<div class="awb-rule-tiers"><div class="awb-rule-tier awb-rule-tier-header"><span>Tier</span><span>DC</span><span>Hours</span></div>'+tierTable+'</div>'+
  '<div class="awb-rule-fields">'+field('Maximum batch size','Maximum 100. Every batch still makes one brewing check and takes the same time as a single potion.',numbers('maxBatch',r.maxBatch,{min:1,max:100}))+'</div>');
 const optional=sheet(app,'potion-optional','Optional Brewing Rules',
  'Reserved for optional potion-brewing mechanics to be defined in a future update.',
  '<p class="awb-muted">No optional brewing mechanics are enabled or changed by this section yet.</p>');
 const drinkRules=sheet(app,'drink-brewing-rules','Drink Brewing Mechanics',
   'Independent of potion crafting; fixed rules based on Notion Brewing and agreed November 2026 changes.',
   '<div class="awb-rule-static">'+
   '<p><strong>Tool:</strong> Intelligence (Brewer’s Supplies), carried and proficient.</p>'+
   '<p><strong>Categories:</strong> Curative, Poisonous and Reactive; one rarity tier per category. Same-tier duplicates grant advantage to positive or negative selection.</p>'+
   '<p><strong>Brews:</strong> Moonshine 8 hours / CON DC 20; Spirits 24 hours / DC 18; Ale and Mead 48 hours / DC 16; Wine 72 hours / DC 14.</p>'+
   '<p><strong>CON DC modifier by quality:</strong> below 0: +4; 0–10: 0; 11–18: −1; 19–20: −2; 21+: −3.</p>'+
   '<p><strong>Quality:</strong> the visible brewer check determines drink quality and its eventual CON save DC. A separate, silent Brewer’s Supplies check for each reagent category reduces drawback severity by one tier when its result is at least five above the reagent DC (Common 12, Rare 14, Exotic 16). It does not identify or hide drawbacks.</p>'+
   '<p><strong>Doses:</strong> 1d5 per Brewer’s Supplies proficiency point (expertise doubled), keep the highest; silent.</p>'+
   '<p><strong>Dice visibility:</strong> Only the primary brew check and one CON save per consumed dose appear in chat; drawback-severity checks, table selections and dose dice are silent.</p>'+
   '<p><strong>Results:</strong> Consumable Item with brewer, reagent list, all positive and negative effects and durations, plus calculated CON DC. Variable effect dice reroll on consumption. Unsupported automation is labelled GM-resolved.</p>'+
   '</div>');
 const creatureCfg=app.services.creatureConfig?.()||defaultCreatureConfig();
 const creatureRules=sheet(app,'creature-harvest-rules','Harvesting Mechanics',
  'Creature types map to raw material properties; CR controls DC and silent rarity, while size caps success-based quantity.',
  '<div class="awb-rule-static">'+
  '<p><strong>Checks:</strong> Intelligence (Monster Harvesting Tools) if proficient and carried; proficient Medicine or Survival at disadvantage.</p>'+
  '<p><strong>Yield:</strong> one generic creature tissue Item on a straight success; +1 per '+creatureCfg.marginStep+' over DC, capped by size. The material can be prepared into one chosen equal-tier reagent per unit.</p>'+
  '<p><strong>Source:</strong> drag an NPC Actor/Token or choose its type, CR and size manually. Linked creatures permit one attempt, including failures; GM Reset Harvest overrides this.</p>'+
  '<p><strong>Rarity:</strong> one silent d10000 per successful harvest; CR-based chances and DCs are editable under Creature Harvesting.</p>'+
  '</div><button type="button" data-gm-kind="creature">Edit creature-type mappings, CR and size tables</button>');
 const fundamentals=sheet(app,'general-fundamentals','Fixed Crafting Fundamentals',
  'These are core rules; changing them would require updates to the crafting and inventory pipelines.',
  '<div class="awb-rule-static"><p><strong>Tool check:</strong> Intelligence + a recipe-approved, proficient brewing tool.</p>'+
  '<p><strong>Dice:</strong> Initial and follow-up d20s use native D&D 5e checks. Brewing bonus, partial and percentile rolls appear in Foundry chat / Dice So Nice.</p>'+
  (showGather?'<p><strong>Herb finding:</strong> Intelligence (Nature) locates one source-linked herb; weighted selection uses a silent d10000.</p>'+
    '<p><strong>Herb gathering:</strong> Wisdom (Herbalism Kit) or Intelligence (Nature) with disadvantage; one attempted harvest per find.</p>':'')+
  '<p><strong>Material preparation:</strong> 1 herb or creature tissue → 1 chosen reagent; no check.</p>'+
  '<p><strong>Reagent value:</strong> Common 1, Rare 3, Exotic 9; downgrades only, with unspent change returned. No check.</p>'+
  '<p><strong>Timing:</strong> GM manages elapsed time; extra-time jobs are completed by GM action. No automatic calendar advancement.</p></div>');
 const sections={
  potions:brewing+critical+failure+optional,
  gathering:discovery+harvest+biomeSetup,
  drinks:drinkRules,
  creature:creatureRules,
  general:fundamentals
 };
 const names={potions:'Potion Rules',gathering:'Gathering Rules',drinks:'Drink Rules',creature:'Creature Harvesting Rules',general:'General Rules'};
 const editable=['potions','gathering'].includes(scope);
 return '<div class="awb-rules"><div class="awb-rule-heading"><div><h2>'+esc(names[scope]||names.potions)+'</h2></div>'+
  (editable?'<div class="awb-rule-toolbar"><button type="button" class="awb-primary" data-action="gm-rules-save">Save Rules</button>'+
  '<button type="button" data-action="gm-rules-reset">Restore '+(scope==='gathering'?'Gathering':'Potion')+' Defaults</button></div>':'')+'</div>'+
  (sections[scope]||sections.potions)+'</div>';
}
export function rulesEditorInput(app,event){
 const el=event.target;
 if(!el.matches?.('[data-rule-field]'))return false;
 const draft=ensure(app),path=el.dataset.ruleField.split('.');
 let node=draft;
 while(path.length>1)node=node[path.shift()];
 const key=path[0];
 node[key]=el.tagName==='SELECT'&&key==='twoPassMode'?el.value:Number(el.value);
 app.rulesDirty=true;
 return true;
}
export async function rulesEditorAction(app,action){
 if(!game.user?.isGM)throw Error('GM privileges required.');
 if(action==='gm-rules-save'){
  const draft=ensure(app),current=rulesClone(app.services.rules());
  const valid=validateRules(app.gmKind==='gathering'?
   {...current,gathering:structuredClone(draft.gathering)}:
   {...current,dc:structuredClone(draft.dc),hours:structuredClone(draft.hours),maxBatch:draft.maxBatch,
    critical:structuredClone(draft.critical),failure:structuredClone(draft.failure)});
  await app.services.saveRules(valid);
  app.rulesDraft=app.gmKind==='gathering'?{...rulesClone(valid),dc:draft.dc,hours:draft.hours,maxBatch:draft.maxBatch,critical:draft.critical,failure:draft.failure}:
   {...rulesClone(valid),gathering:draft.gathering};app.rulesDirty=false;
  app.notice={text:'World brewing rules saved and applied to future attempts.',kind:'good'};
  return true;
 }
 if(action==='gm-rules-reset'){
  const confirm=await foundry.applications.api.DialogV2.confirm({
   window:{title:app.gmKind==='gathering'?'Restore Gathering Rules':'Restore Potion Rules'},
   content:app.gmKind==='gathering'?'Restore only Gathering defaults? Biome overrides and Potion settings remain unchanged.':'Restore only Potion defaults? Gathering, Drinks and Creature Harvesting settings remain unchanged.',
   yes:{label:'Restore defaults'},no:{label:'Cancel'},rejectClose:false
  });
  if(confirm){
   const current=rulesClone(app.services.rules()),defaults=defaultRules();
    const restored=app.gmKind==='gathering'?{...current,gathering:structuredClone(defaults.gathering)}:
     {...current,dc:structuredClone(defaults.dc),hours:structuredClone(defaults.hours),maxBatch:defaults.maxBatch,
      critical:structuredClone(defaults.critical),failure:structuredClone(defaults.failure)};
    await app.services.saveRules(validateRules(restored));
    const draft=ensure(app);
    app.rulesDraft=app.gmKind==='gathering'?{...rulesClone(restored),dc:draft.dc,hours:draft.hours,maxBatch:draft.maxBatch,critical:draft.critical,failure:draft.failure}:
     {...rulesClone(restored),gathering:draft.gathering};app.rulesDirty=false;
   app.notice={text:'Default global brewing rules restored.',kind:'good'};
  }
  return true;
 }
 return false;
}
