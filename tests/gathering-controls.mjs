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
assert.match(moduleText,/MID\+'\.gatheringEnabled',MID\+'\.drinkBrewingEnabled',MID\+'\.creatureHarvestEnabled',MID\+'\.creatureHarvestConfig'\]\.includes\(setting.key\)/);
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
const {directoryView}=await import('../scripts/directory-ui.mjs');
const {rulesView}=await import('../scripts/rules-ui.mjs');

const services={
 mappings:()=>({reagents:{},outputs:{}}),
 directories:()=>defaultDirectoryConfig(),
 directoryReport:()=>({issues:[]}),
 recipes:[],herbs:[],
 gatheringEnabled:()=>false,
 rules:()=>defaultRules(),
 ruleSections:()=>({})
};
const app={
 gmKind:'gathering',gmFilter:'all',gmSort:'name',gmSearch:'',
 services
};
let html=directoryView(app);
assert.equal(app.gmKind,'directories','turning off gathering sends GM away from hidden setup');
assert.match(html,/data-gathering-enabled/);
assert.match(html,/Gathering On/);
assert(!html.includes('data-gm-kind="gathering"'),'gathering setup navigation absent while off');
assert(!html.includes('data-action="gm-gather-save"'),'gather settings absent while off');
assert(!html.includes('data-action="gm-gather-import"'));
assert(html.includes('data-gm-kind="rules"'),'Potion Rules tab remains visible');
assert(html.includes('Pick raw-material folder'),'Shared raw material sources remain accessible for preparation');

app.gmKind='rules';html=directoryView(app);
assert(html.includes('Alchemy Rules — Potions'));
assert(html.includes('Optional Brewing Rules'));
assert(!html.includes('Gathering Rules — Herbs'));
assert(!html.includes('name="gathering.findDC"'));
assert(!html.includes('data-rule-field="gathering.findDC"'));
assert(html.includes('data-rule-field="dc.common"'),'potion brewing settings remain active');
assert(html.includes('data-action="gm-rules-save"'),'save control remains visible');
assert(html.includes('data-action="gm-rules-reset"'),'reset control remains visible');

app.services.gatheringEnabled=()=>true;
html=directoryView(app);
assert(html.includes('data-gm-kind="gathering"'),'gathering setup reappears when enabled');
assert(html.includes('Gathering Rules — Herbs'));
assert(html.includes('data-rule-field="gathering.findDC"'));
assert(html.includes('data-rule-field="gathering.gatherDC.common"'));

for(const id of ['alchemy','gathering','drinks','creature','general']){
 assert(html.includes('data-rule-section="'+id+'" open'),id+' top-level group expanded by default');
 assert(html.includes('data-rule-toggle="'+id+'"'),id+' has summary click target');
}
for(const id of ['potion-difficulty','potion-critical','potion-failure','potion-optional',
 'herb-discovery','herb-harvest','herb-biomes','drink-brewing-rules','creature-harvest-rules','general-fundamentals']){
 assert(html.includes('data-rule-subsection="'+id+'"'),id+' remains a normal subsection');
 assert(!html.includes('data-rule-toggle="'+id+'"'),id+' must not independently collapse');
}
app.ruleSectionsDraft={'alchemy':false,'gathering':false};
html=rulesView(app);
assert(html.includes('data-rule-section="alchemy"><summary'),'collapsed alchemy group');
assert(html.includes('data-rule-section="gathering"><summary'),'collapsed gathering group');
assert(html.includes('data-rule-section="drinks" open'),'drink group remains expanded');
assert(html.includes('data-rule-subsection="potion-critical"'),'critical remains nested content');
assert.match(css,/\.awb-rule-section\[open\] > summary i/);
assert.match(css,/\.awb-gathering-switch/);
assert.match(css,/--awb-ui-panel/);
console.log('World gathering switch defaults, UI and GM action guards, silent d10000 and persistent rules rollups passed.');
