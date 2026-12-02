import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {defaultRules} from '../scripts/rules.mjs';
import {defaultDirectoryConfig} from '../scripts/directories.mjs';

const root=path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const moduleText=fs.readFileSync(path.join(root,'scripts/module.mjs'),'utf8');
const workbenchText=fs.readFileSync(path.join(root,'scripts/workbench.mjs'),'utf8');
const rulesText=fs.readFileSync(path.join(root,'scripts/rules-ui.mjs'),'utf8');
const css=fs.readFileSync(path.join(root,'styles/theme-and-cards.css'),'utf8');

assert.match(moduleText,/register\(MID,'gatheringEnabled',\{[^}]*scope:'world'[^}]*default:true/);
assert.match(moduleText,/register\(MID,'ruleSections',\{[^}]*scope:'client'/);
assert.match(moduleText,/if\(\(p.mode==='find'\|\|p.mode==='gather'\)&&!gatheringEnabled\(\)\)throw/);
assert.match(moduleText,/foundHerbs\.clear\(\)/);
assert.match(moduleText,/actor\.unsetFlag\(MID,'herbDiscovery'\)/);
assert.match(moduleText,/gatheringEnabled,setGatheringEnabled,brewingEnabled,setDrinkBrewingEnabled/);
assert.match(moduleText,/creatureConfig,saveCreatureConfig,harvestEligibility/);
assert.match(moduleText,/ruleSections,saveRuleSections,herbalismEligibility/);
assert.match(moduleText,/MID\+'\.gatheringEnabled',MID\+'\.drinkBrewingEnabled',MID\+'\.cookingEnabled',MID\+'\.cookingConfig',MID\+'\.cookingRecipes',MID\+'\.creatureHarvestEnabled',MID\+'\.creatureHarvestConfig'\]\.includes\(setting.key\)/);
assert.match(moduleText,/const selection=await new Roll\('1d10000'\)\.evaluate\(\)/);
assert(!moduleText.includes("const first=await roll('1d100'"),'old d100 herb-selection animation removed');
assert(!moduleText.includes("const second=await roll('1d100'"),'only one random outcome');
const selectionBlock=moduleText.slice(moduleText.indexOf("const selection=await new Roll('1d10000')"),moduleText.indexOf('chosen=weightedPick',moduleText.indexOf("const selection=await new Roll('1d10000')"))+80);
assert(!selectionBlock.includes('toMessage'), 'selection is not posted to chat/DSN');
assert(moduleText.includes('rollNatureHerbs(actor,dc,'),'Nature d20 continues to use native chat check');

assert.match(workbenchText,/if\(!gatherOn&&this\.tab==='gather'\)this\.tab='brew'/);
assert.match(workbenchText,/if\(gatherOn\)tabs\.push\(\['gather'/);
assert.match(fs.readFileSync(path.join(root,'scripts/directory-ui.mjs'),'utf8'),/data-gathering-enabled/);
assert.match(workbenchText,/if\(target\.dataset\.ruleToggle\)/);
assert.match(workbenchText,/event\.preventDefault\(\)/);
assert.match(workbenchText,/this\.ruleSectionsDraft\[target\.dataset\.ruleToggle\]=next/);
assert.match(workbenchText,/await this\.services\.saveRuleSections/);
assert(!rulesText.includes("const gathering=sheet('Find and gather herbs'"),'old uncollapsible setup gone');

globalThis.foundry={utils:{escapeHTML:x=>String(x)}};
globalThis.game={
 user:{isGM:true},
 items:{contents:[]},
 packs:[],
};
const {directoryView,directoryConfigFor,stageDirectory}=await import('../scripts/directory-ui.mjs');
const {rulesView}=await import('../scripts/rules-ui.mjs');

let persisted=defaultRules();
const services={
 mappings:()=>({reagents:{},outputs:{}}),
 directories:()=>defaultDirectoryConfig(),
 directoryReport:()=>({issues:[]}),
 recipes:[],herbs:[],herbRegistry:{herbs:[]},
 gatheringEnabled:()=>false,brewingEnabled:()=>true,creatureEnabled:()=>true,
 creatureConfig:()=>({marginStep:5}),
 rules:()=>persisted,saveRules:async r=>{persisted=r;},
 ruleSections:()=>({}),gatherConfig:()=>({biomeDC:{},herbs:{}})
};
const app={gmKind:'gathering',gmFilter:'all',gmSort:'name',gmSearch:'',services};
let html=directoryView(app);
assert.equal(app.gmKind,'general','turning off gathering returns to General');
assert.match(html,/data-gathering-enabled/);
assert.match(html,/Gathering On/);
assert(!html.includes('data-gm-kind="gathering"'),'gathering setup navigation hidden while disabled');
assert(html.includes('data-gm-kind="rules"'),'Potion Rules remains accessible');
assert(html.includes('data-gm-kind="drinks"'),'Drink Rules accessible when on');
assert(html.includes('data-gm-kind="creature"'),'Creature Harvesting Rules accessible when on');
assert(html.includes('data-gm-kind="general"'),'General settings accessible');
assert(!html.includes('Pick raw-material folder'),'directory content does not leak into General');

app.gmKind='rules';html=directoryView(app);
assert(html.includes('Potion Rules'));
assert(!html.includes('Optional Brewing Rules'),'empty optional potion placeholder removed');
assert(!html.includes('data-rule-field="gathering.findDC"'));
assert(html.includes('data-rule-field="dc.common"'));
assert(html.includes('data-action="gm-rules-save"'));
assert(html.includes('data-action="gm-rules-reset"'));
assert(html.includes('data-rule-subsection="potion-critical"'));
assert(html.includes('data-rule-toggle="potion-critical"'),'subsections individually collapse');

app.services.gatheringEnabled=()=>true;
app.gmKind='general';html=directoryView(app);
assert(html.includes('data-gm-kind="gathering"'),'Gathering Rules appears when enabled');
assert(!html.includes('Herb finding:'),'Gathering mechanics do not leak into General');
assert(!html.includes('gm-pending'),'Potion jobs do not appear in General');
app.gmKind='directories';html=directoryView(app);
assert(!html.includes('gm-pick-cooking')&&!html.includes('gm-pick-creatures'),'Optional source controls do not leak into shared directories');
stageDirectory(app,{herbFolderId:'staged-herbs'});
app.gmKind='cooking';stageDirectory(app,{cookingFolderId:'staged-cooking'});
assert.equal(directoryConfigFor(app).herbFolderId,'','Cooking saves do not include unsaved shared selections');
assert.equal(directoryConfigFor(app).cookingFolderId,'staged-cooking');
app.gmKind='directories';
assert.equal(directoryConfigFor(app).herbFolderId,'staged-herbs');
assert.equal(directoryConfigFor(app).cookingFolderId,'','Shared saves do not include unsaved Cooking selections');
assert.throws(()=>stageDirectory(app,{creatureFolderId:'wrong-tab'}),/another tab/);
app.services.cookingEnabled=()=>false;
app.gmKind='cooking';html=directoryView(app);
assert.equal(app.gmKind,'general','Disabled Cooking returns to General');
assert(!html.includes('data-gm-kind="cooking"'));

app.gmKind='gathering';html=rulesView(app,'gathering');
assert(html.includes('data-rule-field="gathering.findDC"'));
assert(html.includes('data-rule-field="gathering.gatherDC.common"'));
assert(!html.includes('data-rule-field="dc.common"'));
assert(html.includes('data-rule-toggle="herb-discovery"'));
assert(html.includes('data-rule-toggle="herb-harvest"'));

app.gmKind='drinks';html=rulesView(app,'drinks');
assert(html.includes('Drink Brewing Mechanics'));
assert(!html.includes('data-rule-field="dc.common"'));
assert(!html.includes('data-action="gm-rules-save"'),'static drink rules do not falsely offer editable controls');

app.gmKind='creature';html=rulesView(app,'creature');
assert(html.includes('Harvesting Mechanics'));
assert(!html.includes('data-action="gm-rules-reset"'));

app.ruleSectionsDraft={'potion-critical':true,'potion-failure':false};
html=rulesView(app,'potions');
assert(html.includes('data-rule-section="potion-critical" data-rule-subsection="potion-critical" open'));
assert(html.includes('data-rule-section="potion-failure" data-rule-subsection="potion-failure"><summary'));
assert.match(css,/\.awb-module-switches/);
assert.match(css,/\.awb-tabs,/);
assert.match(css,/flex-wrap:wrap/);
assert.match(css,/\.awb-main \{overflow-y:auto/);

const {rulesEditorAction}=await import('../scripts/rules-ui.mjs');
// Scoped saves must preserve every unrelated subsystem property.
app.gmKind='rules';app.rulesDraft=structuredClone(persisted);
app.rulesDraft.dc.common=19;
app.rulesDraft.gathering.findDC=23; // staged edit from another tab
await rulesEditorAction(app,'gm-rules-save');
assert.equal(persisted.dc.common,19);
assert.equal(persisted.gathering.findDC,15,'potion save does not write gathering draft');
assert.equal(app.rulesDraft.gathering.findDC,23,'gathering draft is retained across potion save');

app.gmKind='gathering';
await rulesEditorAction(app,'gm-rules-save');
assert.equal(persisted.gathering.findDC,23);
assert.equal(persisted.dc.common,19,'gathering save preserves potion value');

globalThis.foundry.applications={api:{DialogV2:{confirm:async()=>true}}};
app.gmKind='rules';await rulesEditorAction(app,'gm-rules-reset');
assert.equal(persisted.dc.common,10,'potion reset restores potion defaults');
assert.equal(persisted.gathering.findDC,23,'potion reset leaves gathering settings intact');

app.gmKind='gathering';await rulesEditorAction(app,'gm-rules-reset');
assert.equal(persisted.gathering.findDC,15,'gathering reset restores gathering defaults');
assert.equal(persisted.dc.common,10,'gathering reset leaves potion settings intact');
console.log('GM subsystem tabs, rule roll-ups, scoped save/reset and configuration preservation passed.');
