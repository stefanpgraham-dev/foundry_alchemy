import {cookingSetupView,cookingSetupAction,cookingSetupInput} from './cooking.mjs';
/* GM folder setup and directory-based catalogue (Foundry v14). */
import {itemFolders,folderLabel,itemPacks,packLabel,normalizeDirectoryConfig} from './directories.mjs';
import {KEYS} from './engine.mjs';
import {recipeEditorView,recipeEditorAction} from './recipe-ui.mjs';
import {rulesView,rulesEditorAction} from './rules-ui.mjs';
import {gatherSetupView,gatherAction} from './gathering-ui.mjs';
import {creatureSetupView,creatureAction} from './creature-ui.mjs';

const esc=value=>foundry.utils.escapeHTML(String(value??''));
const label=value=>String(value||'').replace(/_/g,' ').replace(/\b\w/g,c=>c.toUpperCase());
const image=item=>'<img class="awb-art" src="'+esc(item?.img||'icons/svg/item-bag.svg')+'" alt="">';
const button=(action,text,extra='')=>'<button type="button" data-action="'+action+'" '+extra+'>'+esc(text)+'</button>';
const mappings=(app)=>app.mappingDraft||structuredClone(app.services.mappings());
// Staged source changes belong only to the current setup section.
export const DIRECTORY_FIELDS={
 directories:['herbFolderId','herbPackIds','reagentFolderId','reagentPackIds','potionFolderId','potionPackIds','includeSubfolders','rarityMap'],
 cooking:['cookingFolderId','cookingPackIds'],
 creature:['creatureFolderId','creaturePackIds']
};
const scopeOf=app=>Object.hasOwn(DIRECTORY_FIELDS,app.gmKind)?app.gmKind:null;
export function directoryConfigFor(app){
 const scope=scopeOf(app);
 return normalizeDirectoryConfig({...app.services.directories(),...(scope?app.directoryDrafts?.[scope]:null)});
}
export function stageDirectory(app,changes){
 const scope=scopeOf(app);
 if(!scope||Object.keys(changes).some(key=>!DIRECTORY_FIELDS[scope].includes(key)))throw Error('Source settings belong to another tab.');
 app.directoryDrafts??={};
 app.directoryDrafts[scope]={...app.directoryDrafts[scope],...changes};
}
const config=directoryConfigFor;
const report=(app)=>app.services.directoryReport()||{issues:[]};

function folderName(id){
 const f=itemFolders(game).find(x=>x.id===id);
 return f?folderLabel(f,game):'No World Item folder';
}
function packNames(ids){
 const packs=new Map(itemPacks(game.packs).map(pack=>[pack.collection,pack]));
 if(!ids?.length)return 'No Item compendium packs';
 return ids.map(id=>packs.has(id)?packLabel(packs.get(id))+' ('+id+')':id+' (unavailable)').join(' · ');
}
function hasSources(cfg,kind){return Boolean(cfg[kind+'FolderId']||cfg[kind+'PackIds']?.length);}
function noteList(issues){
 if(!issues?.length)return '<p class="awb-empty">No validation problems reported.</p>';
 return '<div class="awb-folder-issues">'+issues.map((issue)=>{
  const open=issue.itemUuid?'<button type="button" data-action="gm-open-item" data-uuid="'+esc(issue.itemUuid)+'" title="Open Item"><i class="fas fa-up-right-from-square"></i></button>':'';
  return '<div class="awb-folder-issue"><i class="fas fa-'+(issue.severity==='error'?'triangle-exclamation':'circle-info')+'"></i><div><strong>'+esc(issue.name)+'</strong><small>'+esc(issue.problem)+'</small></div>'+open+'</div>';
 }).join('')+'</div>';
}
function catalogueToolbar(app){
 const kind=app.gmKind, filters=kind==='herbs'?['all','issues']:['all','mapped','unmapped','issues'];
 if(!filters.includes(app.gmFilter))app.gmFilter='all';
 return '<div class="awb-library-toolbar">'+
  '<label class="awb-search-wrap"><i class="fas fa-search"></i><input data-search="gm" value="'+esc(app.gmSearch)+'" placeholder="Search '+esc(kind)+'…"></label>'+
  button('gm-filter','Filter: '+label(app.gmFilter))+
  button('gm-sort','Sort: '+({name:'A–Z',reverse:'Z–A',tier:'Tier'}[app.gmSort]||'A–Z'))+
  button('gm-refresh','Refresh from sources')+'</div>';
}
function sorted(rows,app){
 const list=[...rows];
 if(app.gmSort==='reverse')list.sort((a,b)=>b.name.localeCompare(a.name));
 else if(app.gmSort==='tier')list.sort((a,b)=>{
  const rank=name=>{const tier=String(name).match(/common|rare|exotic/i)?.[0]?.toLowerCase()||'';
    return {common:0,rare:1,exotic:2}[tier]??3;};
  return rank(a.rarity||a.name)-rank(b.rarity||b.name)||a.name.localeCompare(b.name);
 });
 else list.sort((a,b)=>a.name.localeCompare(b.name));
 return list.filter(x=>x.name.toLowerCase().includes(app.gmSearch.toLowerCase()));
}

export function directoryView(app){
 if(!game.user.isGM)return '<div class="awb-alert awb-alert-warn">Only a GM can configure the world.</div>';
 const enabled=app.services.gatheringEnabled?.()!==false;
 const drinkOn=app.services.brewingEnabled?.()!==false;
  const cookOn=app.services.cookingEnabled?.()===true;
  const creatureOn=app.services.creatureEnabled?.()!==false;
 if(!enabled&&app.gmKind==='gathering')app.gmKind='general';
 if(!drinkOn&&app.gmKind==='drinks')app.gmKind='general';
 if(!cookOn&&app.gmKind==='cooking')app.gmKind='general';
  if(!creatureOn&&app.gmKind==='creature')app.gmKind='general';
 const current=normalizeDirectoryConfig(config(app)),r=report(app),map=mappings(app),kind=app.gmKind;
 const issues=r.issues||[];
 const legacyPotionAvailable=itemPacks(game.packs).some(pack=>pack.collection==='dnd5e.items');
 const suggestLegacy=legacyPotionAvailable&&current.potionPackIds.includes('dnd5e.equipment24')&&!current.potionPackIds.includes('dnd5e.items');
 const legacyHint=suggestLegacy?'<small>The 2024 equipment pack includes a generic Potion of Resistance rather than each damage type. To link the separate resistance recipes, add the legacy SRD Item pack as a second potion source.</small>'+
  button('gm-add-legacy-potions','Add SRD 5.1 Items as potion source'):'';
 const sourceCard=(title,description,field,folderAction,packAction)=>'<div><strong>'+esc(title)+'</strong><small>'+esc(description)+'</small><span>'+esc(folderName(current[field+'FolderId']))+'</span>'+
  '<div class="awb-source-buttons">'+button('gm-pick-'+folderAction,'Pick '+title+' folder')+
  (current[field+'FolderId']?button('gm-clear-'+folderAction,'Clear folder'):'')+'</div>'+
  '<small>Item compendiums (optional)</small><span>'+esc(packNames(current[field+'PackIds']))+'</span>'+
  button('gm-pick-'+packAction+'-packs','Choose compendiums')+(field==='potion'?legacyHint:'')+'</div>';
 const sourceCards={
  herb:sourceCard('Herb sources','Shared raw materials; only gatherable herbs enter biome tables.','herb','herbs','herb'),
  reagent:sourceCard('Reagent sources','Shared by all crafting subsystems.','reagent','reagents','reagent'),
  potion:sourceCard('Potion sources','Recipe output templates.','potion','potions','potion'),
  cooking:sourceCard('Cooking Ingredients','Raw cooking ingredients are prepared into shared reagents. Cooking subfolders are always included.','cooking','cooking','cooking'),
  creature:sourceCard('Creature materials','Dedicated tissue and creature material sources.','creature','creatures','creature')
 };
 const sourceGroup=(...keys)=>'<div class="awb-folder-switches">'+keys.map(k=>sourceCards[k]).join('')+'</div>';
 const sourceFooter='<div class="awb-bottom"><small>'+(app.directoryDrafts?.[kind]?'Unsaved source selections in this tab. ':'')+'Refresh updates the shared catalogue; existing inventory is not deleted.</small>'+
  (app.directoryDrafts?.[kind]?button('gm-discard-sources','Discard changes'):'')+button('gm-refresh','Apply / refresh sources','class="awb-primary"')+'</div>';
 const optionalSources=(key,title)=>'<details class="awb-config-rollup" data-rule-section="'+key+'-sources"'+((app.ruleSectionsDraft||app.services.ruleSections?.()||{})[key+'-sources']===false?'':' open')+'><summary data-rule-toggle="'+key+'-sources">'+title+'</summary><div class="awb-config-body">'+sourceGroup(key)+sourceFooter+'</div></details>';
 const recursive='<label class="awb-directory-recursive"><input type="checkbox" data-directory-recursive '+(current.includeSubfolders?'checked':'')+'> Include subfolders recursively</label>';
 const rarityNames={common:'Common',uncommon:'Uncommon',rare:'Rare',veryrare:'Very Rare',legendary:'Legendary',artifact:'Artifact'};
 const choices=[['common','Common'],['rare','Rare'],['exotic','Exotic'],['unknown','Not categorised']];
 const rarityOptions=Object.entries(rarityNames).map(([type,name])=>
  '<label class="awb-rarity-rule"><span>'+esc(name)+'</span><select data-rarity-map="'+esc(type)+'">'+
   choices.map(([value,title])=>'<option value="'+value+'" '+(current.rarityMap[type]===value?'selected':'')+'>'+title+'</option>').join('')+
   '</select></label>').join('');
 const raritySetup='<details class="awb-rarity-setup"><summary>D&D item rarity → Alchemy tier</summary>'+
  '<p class="awb-muted">Controls how shared raw materials are categorised from Item rarity. Does not change their linked reagent outputs or potion brewing DCs.</p>'+
  '<div class="awb-rarity-grid">'+rarityOptions+'</div></details>';
 const nav='<div class="awb-subtabs">'+[
  ['general','General'],['directories','Directories'],['herbs','Materials ('+app.services.herbs.length+')'],
  ['reagents','Reagents ('+Object.keys(map.reagents||{}).length+'/9)'],['recipes','Recipes ('+app.services.recipes.length+')'],
  ['rules','Potion Rules'],...(enabled?[['gathering','Gathering Rules']]:[]),
  ...(cookOn?[['cooking','Cooking Rules & Recipes']]:[]),...(drinkOn?[['drinks','Drink Rules']]:[]),...(creatureOn?[['creature','Creature Harvesting Rules']]:[])
 ].map(([id,name])=>'<button type="button" data-gm-kind="'+id+'" class="'+(kind===id?'active':'')+'">'+esc(name)+'</button>').join('')+'</div>';
 let body='';
 if(kind==='recipes')body=recipeEditorView(app);
 else if(kind==='rules')body=rulesView(app,'potions');
 else if(kind==='gathering')body=rulesView(app,'gathering')+gatherSetupView(app);
 else if(kind==='drinks')body=rulesView(app,'drinks');
 else if(kind==='creature')body=optionalSources('creature','Creature material sources')+rulesView(app,'creature')+creatureSetupView(app);
  else if(kind==='cooking')body=optionalSources('cooking','Cooking ingredient sources')+cookingSetupView(app);
 else if(kind==='general')body=rulesView(app,'general');
 else if(kind==='directories'){
  body='<p class="awb-muted">Choose World Item folders, Item compendiums, or both. Raw materials must link to their reagent Items. Cooking and Creature source mappings are managed in their own tabs. Potion sources are optional: matching recipe names are linked automatically; existing explicit output links remain authoritative.</p>'+
   sourceGroup('herb','reagent','potion')+recursive+raritySetup+
   '<div class="awb-folder-summary">'+
   '<span><strong>'+Number(r.validHerbs||0)+'</strong> raw materials imported</span>'+
   '<span><strong>'+Number(r.mappedReagents||0)+'/9</strong> reagents mapped</span>'+
   '<span><strong>'+Number(r.mappedPotions||0)+'/'+app.services.recipes.length+'</strong> recipe outputs linked</span>'+
   '<span><strong>'+Number(r.missingPotions||0)+'</strong> unlinked recipes</span>'+ 
   '<span><strong>'+issues.length+'</strong> notices</span></div>'+
   sourceFooter+
   '<h3>Last scan</h3><p class="awb-muted">'+esc(r.scannedAt||'No folder scan has been performed')+
   ' · Added '+(r.added?.length||0)+' · Changed '+(r.changed?.length||0)+' · Removed '+(r.removed?.length||0)+'</p>'+
   '<h3>Validation</h3>'+noteList(issues);
 }else{
  body=catalogueToolbar(app);
  if(kind==='herbs'){
   const herbs=sorted(app.services.herbs,app);
   if(app.gmFilter!=='issues'){
    body+='<div class="awb-mapping-list">'+herbs.map(herb=>{
     const linked=herb.reagents.map(label).join(' / ');
     return '<div class="awb-mapping-card awb-herb-definition" data-mapping-row="'+esc(herb.id)+'">'+
      '<div class="awb-mapping-name"><strong>'+esc(herb.name)+'</strong><small>'+esc(linked)+'</small><small>Alchemy: '+esc(label(herb.rarity))+(herb.sourceRarity?' · D&D: '+esc(herb.sourceRarity):'')+' · '+esc(herb.sourceUuid)+'</small></div>'+
      '<button type="button" data-action="gm-open-item" data-uuid="'+esc(herb.sourceUuid)+'">Open Item</button></div>';
    }).join('')+'</div>';
   }
   if(app.gmFilter==='issues'||issues.some(i=>i.type==='herb'))body+='<h3>Herbs requiring review</h3>'+noteList(issues.filter(i=>i.type==='herb'));
   body+='<p class="awb-muted">Herb entries are generated from selected World Items and compendiums. Different herbs keep their own Item UUIDs even if their Original Source matches. Edit an Item and refresh.</p>';
  }else{
   const data=kind==='reagents'?KEYS.map(id=>({id,name:label(id)})):app.services.recipes;
   const existing=[...game.items.contents].sort((a,b)=>a.name.localeCompare(b.name));
   const opts='<datalist id="awb-world-items">'+existing.map(item=>'<option value="'+esc(item.uuid)+'" label="'+esc(item.name)+'"></option>').join('')+'</datalist>';
   const visible=sorted(data,app).filter(x=>{
    const mapped=Boolean(map[kind]?.[x.id]);
    return !['mapped','unmapped'].includes(app.gmFilter)||(app.gmFilter==='mapped'?mapped:!mapped);
   });
   if(app.gmFilter!=='issues'){
    body+=opts+'<div class="awb-mapping-list">'+visible.map(entry=>{
     const uuid=map[kind]?.[entry.id]||'';
     const item=uuid.startsWith('Item.')?game.items.get(uuid.slice(5)):null;
     return '<div class="awb-mapping-card" data-mapping-row="'+esc(entry.id)+'">'+
      '<div class="awb-mapping-name"><strong>'+esc(entry.name)+'</strong><small>'+esc(uuid?'Mapped':'Unmapped')+'</small></div>'+
      '<div class="awb-mapping-target" data-drop-map="'+esc(entry.id)+'">'+image(item)+
      '<input type="text" list="awb-world-items" data-mapping="'+esc(entry.id)+'" value="'+esc(uuid)+'" placeholder="Drop Item or select UUID"><span class="awb-drop-indicator"><i class="fas fa-hand-point-down"></i></span></div></div>';
    }).join('')+'</div>';
   }
   if(kind==='reagents'&&(app.gmFilter==='issues'||issues.some(i=>i.type==='reagent'))){
    body+='<h3>Reagent warnings</h3>'+noteList(issues.filter(i=>i.type==='reagent'));
   }
   body+='<div class="awb-bottom"><small>'+(kind==='reagents'?'Discovered from selected World Items and compendiums. Drag a compendium Item or enter its UUID to override a classification; then refresh.':'Potion outputs can be selected from configured Potion Sources or linked directly to World/compendium Items in Recipes.')+
     '</small>'+button('gm-save','Save '+kind+' mappings','class="awb-primary"')+'</div>';
  }
 }
 const switches='<div class="awb-module-switches">'+
  '<label class="awb-gathering-switch"><span><strong>Gathering On</strong><small>Show herb finding and gathering rules; existing herbs remain available.</small></span><input type="checkbox" data-gathering-enabled '+(enabled?'checked':'')+'></label>'+
  '<label class="awb-gathering-switch"><span><strong>Cooking On</strong><small>Show Cooking tab and rules; retain recipe knowledge when off.</small></span><input type="checkbox" data-cooking-enabled '+(cookOn?'checked':'')+'></label>'+
   '<label class="awb-gathering-switch"><span><strong>Drink Brewing On</strong><small>Enable drink brewing and its rule reference.</small></span><input type="checkbox" data-drink-brewing-enabled '+(drinkOn?'checked':'')+'></label>'+
  '<label class="awb-gathering-switch"><span><strong>Creature Harvesting On</strong><small>Enable creature harvesting and configuration without deleting materials.</small></span><input type="checkbox" data-creature-harvest-enabled '+(creatureOn?'checked':'')+'></label></div>';
 return '<section class="awb-panel awb-gm"><div class="awb-panel-heading"><div><h2>Alchemy world configuration</h2><p>World-wide sources and subsystem settings · GM-only</p></div>'+
  (['rules','recipes'].includes(kind)?button('gm-pending','Pending potion brews'):'')+'</div>'+nav+
  (kind==='general'?switches:'')+body+'</section>';
}

export async function directoryAction(app,action,target){
 if(!game.user.isGM)throw new Error('GM privileges required.');
 if(action.startsWith('gm-cooking-')){
  const result=await cookingSetupAction(app,action,target);
  if(typeof result==='string'){
   app.notice={text:result,kind:'good'};
   ui.notifications?.info?.(result);
  }
  return result;
 }
  if(action.startsWith('gm-creature-')){
   if(app.services.creatureEnabled?.()===false)throw Error('Creature harvesting disabled.');
   return creatureAction(app,action);
  }
  if(action.startsWith('gm-gather-')){
  if(app.services.gatheringEnabled?.()===false)throw Error('Gathering is disabled in GM Setup.');
  return gatherAction(app,action);
 }
 if(action.startsWith('gm-recipe-'))return recipeEditorAction(app,action,target);
  if(action.startsWith('gm-rules-'))return rulesEditorAction(app,action);
 if(action==='gm-open-item'){
  const doc=target.dataset.uuid?await fromUuid(target.dataset.uuid):null;
  if(doc?.sheet)doc.sheet.render(true);
  return true;
 }
 if(action==='gm-filter'){
  const possible=app.gmKind==='herbs'?['all','issues']:['all','mapped','unmapped','issues'];
  app.gmFilter=possible[(possible.indexOf(app.gmFilter)+1)%possible.length];return true;
 }
 if(action==='gm-sort'){
  const possible=['name','reverse','tier'];
  app.gmSort=possible[(possible.indexOf(app.gmSort)+1)%possible.length];return true;
 }
 if(['gm-clear-herbs','gm-clear-cooking','gm-clear-creatures','gm-clear-reagents','gm-clear-potions'].includes(action)){
  const key=action==='gm-clear-herbs'?'herbFolderId':action==='gm-clear-cooking'?'cookingFolderId':action==='gm-clear-creatures'?'creatureFolderId':action==='gm-clear-reagents'?'reagentFolderId':'potionFolderId';
  stageDirectory(app,{[key]:''});
  return true;
 }
 if(action==='gm-add-legacy-potions'){
  if(!itemPacks(game.packs).some(pack=>pack.collection==='dnd5e.items'))
   throw new Error('The SRD 5.1 Items compendium is not available.');
  const cfg=normalizeDirectoryConfig(config(app));
  stageDirectory(app,{potionPackIds:[...new Set([...cfg.potionPackIds,'dnd5e.items'])]});
  return true; // Staged; GM must review Refresh from sources before applying.
 }
 if(['gm-pick-herb-packs','gm-pick-cooking-packs','gm-pick-creature-packs','gm-pick-reagent-packs','gm-pick-potion-packs'].includes(action)){
  const isCooking=action==='gm-pick-cooking-packs',isHerb=action==='gm-pick-herb-packs',isCreature=action==='gm-pick-creature-packs',isPotion=action==='gm-pick-potion-packs';
  const key=isCooking?'cookingPackIds':isHerb?'herbPackIds':isCreature?'creaturePackIds':isPotion?'potionPackIds':'reagentPackIds';
  const packs=itemPacks(game.packs).sort((a,b)=>packLabel(a).localeCompare(packLabel(b)));
  if(!packs.length)throw new Error('No accessible Item compendium packs are available.');
  const selected=new Set(normalizeDirectoryConfig(config(app))[key]);
  const choices=packs.map(pack=>'<label class="awb-pack-choice"><input type="checkbox" name="itemPacks" value="'+
   esc(pack.collection)+'" '+(selected.has(pack.collection)?'checked':'')+'><span>'+
   esc(packLabel(pack))+'</span><small>'+esc(pack.collection)+'</small></label>').join('');
  const chosen=await foundry.applications.api.DialogV2.wait({
   window:{title:isCooking?'Choose Cooking Ingredient Compendiums':isHerb?'Choose Herb Compendiums':isCreature?'Choose Creature Material Compendiums':isPotion?'Choose Potion Compendiums':'Choose Reagent Compendiums'},
   content:'<div class="awb awb-pack-picker"><p>Select any number of Item compendiums. Leave unchecked to use World Items only.</p>'+
    choices+'</div>',
   buttons:[{action:'choose',label:'Use selected packs',default:true,
    callback:(_event,button)=>[...button.form.querySelectorAll('input[name="itemPacks"]:checked')].map(x=>x.value)},
    {action:'cancel',label:'Cancel'}],rejectClose:false
  });
  if(!chosen)return true;
  stageDirectory(app,{[key]:chosen});
  return true;
 }
 if(['gm-pick-herbs','gm-pick-cooking','gm-pick-creatures','gm-pick-reagents','gm-pick-potions'].includes(action)){
  const folders=itemFolders(game).sort((a,b)=>folderLabel(a,game).localeCompare(folderLabel(b,game)));
  if(!folders.length)throw new Error('Create a World Item folder before selecting a directory.');
  const key=action==='gm-pick-herbs'?'herbFolderId':action==='gm-pick-cooking'?'cookingFolderId':action==='gm-pick-creatures'?'creatureFolderId':action==='gm-pick-reagents'?'reagentFolderId':'potionFolderId';
  const choices=folders.map(folder=>'<option value="'+esc(folder.id)+'" '+(config(app)[key]===folder.id?'selected':'')+'>'+esc(folderLabel(folder,game))+'</option>').join('');
  const choice=await foundry.applications.api.DialogV2.wait({
   window:{title:action==='gm-pick-herbs'?'Pick raw-material directory':action==='gm-pick-cooking'?'Pick Cooking Ingredients directory':action==='gm-pick-creatures'?'Pick creature material directory':action==='gm-pick-reagents'?'Pick reagent directory':'Pick potion directory'},
   content:'<div class="awb"><label class="awb-field"><span>World Item folder</span><select name="folder">'+choices+'</select></label><p>Subfolders can be included recursively from the main setup screen.</p></div>',
   buttons:[{action:'choose',label:'Select folder',default:true,callback:(_event,button)=>button.form.elements.folder.value},{action:'cancel',label:'Cancel'}],
   rejectClose:false
  });
  if(!choice)return true;
  stageDirectory(app,{[key]:choice});
  // Source selections are staged until the GM reviews Refresh from sources.
  return true;
 }
 if(action==='gm-discard-sources'){if(scopeOf(app)&&app.directoryDrafts)delete app.directoryDrafts[scopeOf(app)];return true;}
 if(action==='gm-refresh'){await refreshWithConfirmation(app);return true;}
 return false;
}

async function refreshWithConfirmation(app){
 const proposed=normalizeDirectoryConfig(config(app));
 if(!(hasSources(proposed,'herb')||hasSources(proposed,'creature')||hasSources(proposed,'cooking'))||!hasSources(proposed,'reagent'))
  throw new Error('Choose at least one raw-material source (herbs, cooking or creature materials) and a reagent source.');
 const scan=await app.services.previewDirectories(proposed),r=scan.report;
 const shortIssues=r.issues.slice(0,12).map(i=>'<li><strong>'+esc(i.name)+'</strong>: '+esc(i.problem)+'</li>').join('');
 const issueText=r.issues.length?'<h3>Validation notices ('+r.issues.length+')</h3><ul>'+shortIssues+'</ul>'+(r.issues.length>12?'<p>Additional issues will appear in GM validation.</p>':''):'<p>No validation notices.</p>';
 const content='<div class="awb awb-directory-preview"><p><strong>'+r.validHerbs+' valid herbs</strong> from '+r.herbItems+' Items; <strong>'+r.mappedReagents+'/9 reagents</strong> from '+r.reagentItems+' Items.</p>'+
  '<p><strong>'+r.mappedPotions+'/'+app.services.recipes.length+' recipe outputs linked</strong> ('+r.automaticPotions+
   ' automatically matched, '+r.manualPotions+' explicitly linked, '+r.retainedPotions+' retained) from '+
   r.potionItems+' alchemy Items in '+r.potionSourceItems+' scanned source Items.</p>'+
  '<p><strong>'+r.missingPotions+' unlinked</strong>; '+r.ambiguousPotions+
   ' ambiguous. A single equipment compendium may not include all 44 recipe-specific potions or poisons. Missing recipes are never assigned an unrelated Item.</p>'+
  '<p>Changes: '+r.added.length+' added, '+r.changed.length+' updated, '+r.removed.length+' removed.</p>'+
  '<p>Each herb must have at least one valid linked reagent Item. Invalid herbs will be excluded until corrected.</p>'+
  issueText+'<p>Apply this world/compendium catalogue? Existing character inventory Items are not deleted.</p></div>';
 const accepted=await foundry.applications.api.DialogV2.confirm({
  window:{title:'Alchemy — Preview Directory Refresh'},content,
  yes:{label:'Apply scan'},no:{label:'Cancel'},rejectClose:false
 });
 if(!accepted)return;
 const result=await app.services.refreshDirectories(proposed);
 if(scopeOf(app)&&app.directoryDrafts)delete app.directoryDrafts[scopeOf(app)];app.mappingDraft=null;
 app.notice={text:'Updated '+result.validHerbs+' herbs, '+result.mappedReagents+'/9 reagents and '+result.mappedPotions+'/'+app.services.recipes.length+' recipe output links ('+result.missingPotions+' unlinked).',kind:result.missingPotions?'warn':'good'};
}
