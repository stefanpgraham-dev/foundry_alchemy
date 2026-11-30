/* Herb-gathering screens share the existing ApplicationV2 event delegation. */
import {BIOMES,DISCOVERY_TIERS,biomeCoverage,discoveryTable,eligibleSpecificHerbs,registryDiscrepancies,specificFindDC,rarityGatherDC} from './gathering.mjs';
const esc=value=>foundry.utils.escapeHTML(String(value??''));
const nice=value=>String(value||'').replaceAll('_',' ').replace(/\b\w/g,m=>m.toUpperCase());
const art=herb=>'<img class="awb-art" alt="" src="'+esc(herb.img||'icons/svg/item-bag.svg')+'">';
const sourceList=app=>app.services.herbs||[];
const settings=app=>app.gatherOverridesDraft||structuredClone(app.services.gatherConfig());
const button=(action,name,cls='')=>'<button type="button" '+(cls?'class="'+cls+'" ':'')+'data-action="'+action+'">'+esc(name)+'</button>';

export function gatherView(app){
 const biome=BIOMES.includes(app.gatherBiome)?app.gatherBiome:BIOMES[0],herbs=sourceList(app);
 const rules=app.services.rules().gathering,overrides=app.services.gatherConfig();
 const findDC=overrides.biomeDC?.[biome]??rules.findDC;
 const coverage=biomeCoverage(herbs,biome),eligible=eligibleSpecificHerbs(herbs,biome);
 const findMode=app.gatherFindMode==='specific'?'specific':'random';
 const target=eligible.find(h=>h.id===app.gatherSpecificId)||eligible[0]||null;
 const specificDC=target?specificFindDC(findDC,target.rarity,rules):findDC;
 const found=app.actor.getFlag?.('alchemy-workbench','herbDiscovery')||app.gatherFound;
 const current=found&&found.biome===biome?found:null;
 const method=app.gatherMethod==='nature'?'nature':'herbalism';
 const kit=app.services.herbalismEligibility?.(app.actor)||{ok:false,errors:['Herbalism Kit unavailable.']};
 const nature=app.services.natureEligibility?.(app.actor)||{ok:false,errors:['Nature skill roll unavailable.']};
 const canGather=method==='herbalism'?kit.ok:nature.ok;
 const tier=DISCOVERY_TIERS.includes(app.gatherTableTier)?app.gatherTableTier:'common';
 const table=discoveryTable(herbs,biome,tier);
 const biomeOptions=BIOMES.map(x=>'<option value="'+esc(x)+'" '+(x===biome?'selected':'')+'>'+esc(x)+'</option>').join('');
 const tierOptions=DISCOVERY_TIERS.map(x=>'<option value="'+x+'" '+(x===tier?'selected':'')+'>'+nice(x)+'</option>').join('');
 const herbOptions=eligible.map(x=>'<option value="'+esc(x.id)+'" '+(x.id===target?.id?'selected':'')+'>'+esc(x.name)+' ('+nice(x.rarity)+')</option>').join('');
 const list=table.map(row=>'<div class="awb-gather-row">'+art(row.herb)+
  '<div><strong>'+esc(row.herb.name)+'</strong><small>'+nice(row.tier)+' · '+row.herb.reagents.map(nice).join(' / ')+'</small></div>'+
  '<b>'+row.probability.toFixed(1)+'%</b></div>').join('');
 return '<div class="awb-two-col awb-gather-layout">'+
  '<section class="awb-panel"><div class="awb-panel-heading"><div><h2>Find Herbs</h2>'+
  '<p class="awb-muted">Intelligence (Nature) identifies an actual herb from your linked World folder or compendium. No Item is awarded until gathering succeeds.</p></div></div>'+
  '<label class="awb-field"><span>Environment</span><select data-gather-biome>'+biomeOptions+'</select></label>'+
  '<div class="awb-gather-stats"><span><strong>'+coverage.count+'</strong> varieties</span>'+
  '<span><strong>'+coverage.available.length+'/9</strong> reagent types</span>'+
  '<span><strong>DC '+findDC+'</strong> Nature (biome)</span></div>'+
  '<label class="awb-field"><span>Search</span><select data-gather-mode>'+
  '<option value="random" '+(findMode==='random'?'selected':'')+'>Find an available herb (random)</option>'+
  '<option value="specific" '+(findMode==='specific'?'selected':'')+'>Look for a specific herb</option></select></label>'+
  (findMode==='specific'?'<label class="awb-field"><span>Target herb</span><select data-gather-herb>'+herbOptions+'</select></label>'+
   '<p class="awb-muted">Specific search DC '+specificDC+' = biome '+findDC+' + '+(specificDC-findDC)+' ('+nice(target?.rarity||'common')+' rarity).</p>':
   '<div class="awb-gather-steps"><p><b>DC '+findDC+'</b> Common</p><p><b>DC '+(findDC+rules.rareMargin)+'</b> Rare</p><p><b>DC '+(findDC+rules.exoticMargin)+'</b> Exotic</p></div>'+
   '<p class="awb-muted">The result selects the highest unlocked tier available in the biome. Herbs within that tier are chosen by relative source weight.</p>')+
  '<div class="awb-bottom"><button type="button" class="awb-primary" data-action="gather-find" '+
   (!nature.ok||!eligible.length||app.busy?'disabled':'')+'>Find Herbs (Nature)</button></div>'+
  '<div class="awb-panel-heading"><h3>Gather a discovered herb</h3></div>'+
  (current?'<div class="awb-gather-row">'+art(current)+'<div><strong>'+esc(current.name)+'</strong>'+
   '<small>'+nice(current.rarity)+' · Gathering DC '+rarityGatherDC(current.rarity,rules)+'</small></div></div>':
   '<p class="awb-muted">Find Herbs first. An identified herb allows one harvesting attempt; it is lost after the attempt.</p>')+
  '<label class="awb-field"><span>Gathering check</span><select data-gather-method>'+
  '<option value="herbalism" '+(method==='herbalism'?'selected':'')+'>Wisdom (Herbalism Kit)</option>'+
  '<option value="nature" '+(method==='nature'?'selected':'')+'>Intelligence (Nature), disadvantage</option></select></label>'+
  (canGather?'':'<div class="awb-alert awb-alert-warn">'+
   esc((method==='nature'?nature:kit).errors?.join(' ')||'The selected check is unavailable.')+'</div>')+
  '<div class="awb-gather-steps"><p><b>DC met</b> 1 herb</p><p><b>DC +'+rules.plusFive+'</b> '+rules.yield2+' herbs</p>'+
  '<p><b>DC +'+rules.plusTen+'</b> '+rules.yield3+' herbs</p></div>'+
  '<button type="button" class="awb-primary" data-action="gather-roll" '+
  (!current||!canGather||app.busy?'disabled':'')+'>Gather '+esc(current?.name||'Herbs')+'</button>'+
  '</section>'+
  '<section class="awb-panel"><div class="awb-panel-heading"><div><h2>'+esc(biome)+' · Discovery Table</h2>'+
  '<p class="awb-muted">Probabilities apply within the unlocked rarity tier, not across tiers.</p></div></div>'+
  '<label class="awb-field"><span>Preview rarity</span><select data-gather-tier>'+tierOptions+'</select></label>'+
  '<div class="awb-item-list awb-gather-list">'+(list||'<p class="awb-empty">No mapped herbs of this rarity in this biome.</p>')+'</div>'+
  '<h3>Reagent coverage</h3><p class="awb-muted">'+(coverage.missing.length?'Missing: '+esc(coverage.missing.map(nice).join(', ')):
   'All nine reagent combinations can be harvested.')+'</p>'+
  '</section></div>';
}
export function gatherSetupView(app){
 const expanded=id=>(app.ruleSectionsDraft||app.services.ruleSections?.()||{})[id]===true?' open':'';
 const available=sourceList(app),d=settings(app),registry=app.services.herbRegistry||{herbs:[]};
 const rules=app.services.rules(),chosen=BIOMES.includes(app.gatherBiome)?app.gatherBiome:BIOMES[0];
 const rows=BIOMES.map(biome=>{
  const coverage=biomeCoverage(available,biome),dc=d.biomeDC?.[biome]||'';
  return '<div class="awb-gather-biome-row"><button type="button" data-gather-pick="'+esc(biome)+'" class="'+(chosen===biome?'selected':'')+'">'+esc(biome)+'</button>'+
   '<strong class="'+(coverage.missing.length?'awb-text-warning':'')+'">'+coverage.available.length+'/9</strong>'+
   '<label>Find DC <input type="number" min="1" max="40" placeholder="'+rules.gathering.findDC+'" data-gather-dc="'+esc(biome)+'" value="'+esc(dc)+'"></label></div>';
 }).join('');
 const linked=new Set(available.map(h=>h.name.toLowerCase()));
 const newHerbs=(registry.herbs||[]).filter(h=>h.new);
 const missing=newHerbs.filter(h=>!linked.has(h.name.toLowerCase()));
 const caveats=registryDiscrepancies(available);
 const originalTierConflicts=(registry.herbs||[]).filter(h=>h.reagents?.some(key=>!key.startsWith(h.rarity+'_')));
 const list=DISCOVERY_TIERS.flatMap(t=>discoveryTable(available,chosen,t));
 const weightRows=list.map(({herb,probability})=>
  '<div class="awb-gather-weight-row">'+art(herb)+'<span><strong>'+esc(herb.name)+'</strong><small>'+esc(nice(herb.rarity))+' · '+probability.toFixed(1)+'% within tier</small></span>'+
  '<label>Weight <input type="number" min="0" max="100" step="1" data-gather-weight="'+esc(herb.sourceUuid)+'" value="'+esc(d.herbs?.[herb.sourceUuid]?.weight??herb.gatherWeight??1)+'"></label></div>'
 ).join('');
 return '<section class="awb-panel awb-gm awb-gather-setup">'+
  '<div class="awb-panel-heading"><div><h2>Herb finding by biome</h2><p class="awb-muted">Nature DC per biome determines discovery. Global gathering DCs are based on herb rarity, and +5/+10 yield settings remain under Rules.</p></div>'+
  button('gm-gather-save','Save biome tables','awb-primary')+'</div>'+
  '<div class="awb-folder-summary"><span><strong>'+available.length+'</strong> linked herb Items</span>'+
  '<span><strong>'+missing.length+'</strong> suggested herbs not imported</span>'+
  '<span><strong>'+caveats.length+'</strong> Notion/source differences</span>'+ 
  '<span><strong>'+originalTierConflicts.length+'</strong> canonical tier inconsistencies</span></div>'+
  '<details class="awb-config-rollup" data-rule-section="gather-biomes"'+expanded('gather-biomes')+'><summary data-rule-toggle="gather-biomes">Biome Discovery DCs &amp; Coverage</summary><div class="awb-config-body"><div class="awb-gather-biomes">'+rows+'</div></div></details>'+
  '<details class="awb-config-rollup" data-rule-section="gather-weights"'+expanded('gather-weights')+'><summary data-rule-toggle="gather-weights">Relative Herb Weights · '+esc(chosen)+'</summary><div class="awb-config-body">'+
  '<p class="awb-muted">0 removes a herb from the table. Discovery checks determine rarity; weights only change odds between herbs of that rarity.</p>'+
  '<div class="awb-gather-weights">'+(weightRows||'<p class="awb-empty">No linked herbs in this biome yet.</p>')+'</div></div></details>'+
  '<div class="awb-bottom"><div><strong>New regional plants ('+newHerbs.length+')</strong><p class="awb-muted">'+esc(missing.map(h=>h.name).join(', ')||'All proposed herb names are present in the linked catalogue.')+'</p>'+
  '<p class="awb-muted">Import creates World Items with reagent UUID links, pictures and descriptions. It never replaces existing Items. Refresh herb sources after importing.</p></div>'+
  button('gm-gather-import','Install missing biome herbs','awb-primary')+'</div>'+
  
  '<div class="awb-bottom"><div><strong>Bundled botanical artwork</strong>'+
  '<p class="awb-muted">The 23 new regional herb paintings are included locally as JPEGs. The original 43 Notion images have not been bundled; existing custom art is preserved. These controls only modify World Items, never compendium entries.</p></div>'+
  button('gm-gather-artwork','Update missing/default art')+
  button('gm-gather-artwork-force','Replace all available herb art')+'</div>'+
'<details><summary>Notion herb tiers ('+originalTierConflicts.length+' anomalies)</summary><p class="awb-muted">These are pre-existing Notion definitions where the herb rarity differs from the reagent tier; no automatic changes are made.</p>'+
  originalTierConflicts.map(h=>'<p><strong>'+esc(h.name)+'</strong> · Herb '+esc(h.rarity)+' → '+esc(h.reagents.join(' / '))+'</p>').join('')+'</details>'+
  '<details><summary>Notion/source comparison ('+caveats.length+')</summary>'+
  '<div class="awb-folder-issues">'+(caveats.map(c=>'<p><strong>'+esc(c.name)+'</strong> · '+esc(c.message)+'</p>').join('')||'<p>No property differences detected for matched herbs.</p>')+'</div></details>'+
  '</section>';
}
export function gatherInput(app,event){
 const el=event.target;
 if(el.matches?.('[data-gather-biome]')){app.gatherBiome=el.value;app.gatherSpecificId=null;app.gatherFound=null;void app.render();return true;}
 if(el.matches?.('[data-gather-mode]')){app.gatherFindMode=el.value;void app.render();return true;}
 if(el.matches?.('[data-gather-herb]')){app.gatherSpecificId=el.value;void app.render();return true;}
 if(el.matches?.('[data-gather-tier]')){app.gatherTableTier=el.value;void app.render();return true;}
 if(el.matches?.('[data-gather-method]')){app.gatherMethod=el.value;void app.render();return true;}
 if(el.matches?.('[data-gather-dc]')){
  app.gatherOverridesDraft??=structuredClone(app.services.gatherConfig());
  app.gatherOverridesDraft.biomeDC??={};
  const n=el.value===''?null:Number(el.value);
  if(n===null)delete app.gatherOverridesDraft.biomeDC[el.dataset.gatherDc];
  else app.gatherOverridesDraft.biomeDC[el.dataset.gatherDc]=n;
  return true;
 }
 if(el.matches?.('[data-gather-weight]')){
  app.gatherOverridesDraft??=structuredClone(app.services.gatherConfig());
  app.gatherOverridesDraft.herbs??={};
  app.gatherOverridesDraft.herbs[el.dataset.gatherWeight]??={};
  app.gatherOverridesDraft.herbs[el.dataset.gatherWeight].weight=Number(el.value);
  return true;
 }
 return false;
}
export async function gatherAction(app,action){
 if(action==='gather-find'){
  const biome=BIOMES.includes(app.gatherBiome)?app.gatherBiome:'Caves';
  const all=eligibleSpecificHerbs(sourceList(app),biome);
  const herb=all.find(h=>h.id===app.gatherSpecificId)||all[0];
  const findMode=app.gatherFindMode==='specific'?'specific':'random';
  if(findMode==='specific'&&!herb)throw Error('Select a herb from this biome.');
  const result=await app.services.submit({mode:'find',actorId:app.actor.id,biome,findMode,
   ...(findMode==='specific'?{herbId:herb.id}:{})});
  app.gatherFound=result?.found||null;
  app.notice={text:result?.message||'Finding resolved; check the chat.',kind:result?.found?'good':'warn'};
  return true;
 }
 if(action==='gather-roll'){
  const method=app.gatherMethod==='nature'?'nature':'herbalism';
  const result=await app.services.submit({mode:'gather',actorId:app.actor.id,biome:app.gatherBiome,method});
  app.gatherFound=null;
  app.notice={text:result||'Gathering resolved. Review the chat log.',kind:'good'};
  return true;
 }
 if(!game.user.isGM)throw Error('Only the GM can configure gathering tables.');
 if(action==='gm-gather-save'){
  const valid=await app.services.saveGatherConfig(settings(app));
  app.gatherOverridesDraft=structuredClone(valid);
  app.notice={text:'Biome DC overrides and herb weights saved.',kind:'good'};return true;
 }
 if(action==='gm-gather-artwork'||action==='gm-gather-artwork-force'){
  const force=action==='gm-gather-artwork-force';
  const confirmed=await foundry.applications.api.DialogV2.confirm({
   window:{title:force?'Replace existing herb artwork':'Fill missing herb artwork'},
   content:force?'<p>Replace custom images for matching World Items wherever a bundled herb image exists? Compendium Items remain unchanged.</p>':
    '<p>Replace only blank/default placeholder images and the module\'s older herb SVG illustrations. Custom World Item artwork remains untouched.</p>',
   yes:{label:force?'Replace available images':'Update default images'},no:{label:'Cancel'},rejectClose:false
  });
  if(!confirmed)return true;
  const result=await app.services.updateHerbArtwork({overwriteCustom:force});
  app.notice={text:'Updated '+result.updated+' World Item images; '+result.custom+
   ' custom images protected, '+result.unbundled+' without bundled art, '+result.failed+' errors.',kind:result.failed?'warn':'good'};
  return true;
 }
 if(action==='gm-gather-import'){
  const confirmed=await foundry.applications.api.DialogV2.confirm({
   window:{title:'Import new biome herbs'},
   content:'Import the suggested 23 endemic herbs as World Items? Existing named Items will not be replaced. Reagent mappings must be configured first. The module will add a herb World folder source if needed.',
   yes:{label:'Import missing herbs'},no:{label:'Cancel'},rejectClose:false
  });
  if(!confirmed)return true;
  const result=await app.services.importGatherHerbs();
  app.notice={text:result,kind:'good'};return true;
 }
 return false;
}
