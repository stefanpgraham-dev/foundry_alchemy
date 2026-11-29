import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {defaultRules,validateRules} from '../scripts/rules.mjs';
import {discoveryTable,discoveredTier,eligibleSpecificHerbs,
 specificFindDC,rarityGatherDC,weightedPick} from '../scripts/gathering.mjs';
import {rollNatureHerbs,natureEligibility} from '../scripts/eligibility.mjs';
const root=path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const registry=JSON.parse(fs.readFileSync(path.join(root,'data/herb-registry.json'),'utf8'));
const herbs=registry.herbs.map((h,i)=>({...h,id:'h'+i,sourceUuid:'Item.h'+i,gatherWeight:1}));
const rules=defaultRules().gathering;
assert.equal(rules.findDC,15);
assert.deepEqual(rules.gatherDC,{common:12,rare:17,exotic:22});
assert.deepEqual(rules.specificBonus,{common:0,rare:5,exotic:10});
assert.equal(discoveredTier(14,15,herbs,'Forest'),null);
assert.equal(discoveredTier(15,15,herbs,'Forest'),'common');
assert.equal(discoveredTier(19,15,herbs,'Forest'),'common');
assert.equal(discoveredTier(20,15,herbs,'Forest'),'rare');
assert.equal(discoveredTier(24,15,herbs,'Forest'),'rare');
assert.equal(discoveredTier(25,15,herbs,'Forest'),'exotic');
for(const biome of registry.biomes){
 for(const tier of ['common','rare','exotic']){
  const rows=discoveryTable(herbs,biome,tier);
  assert(rows.length>0,biome+' missing '+tier+' source.');
  assert(Math.abs(rows.reduce((n,x)=>n+x.probability,0)-100)<.00001);
  assert(rows.every(r=>r.herb.rarity===tier&&r.herb.sourceUuid));
  assert.equal(weightedPick(rows,1).tier,tier);
  assert.equal(weightedPick(rows,10000).tier,tier);
 }
}
assert.equal(eligibleSpecificHerbs(herbs,'Jungle').length,
 herbs.filter(h=>h.biomes.includes('Jungle')).length);
const one=herbs.find(h=>h.name==='Rimeberry');
const none=herbs.map(h=>h.id===one.id?{...h,gatherWeight:0}:h);
assert(!discoveryTable(none,'Tundra','common').some(r=>r.herb.id===one.id));
assert.equal(specificFindDC(15,'common',rules),15);
assert.equal(specificFindDC(15,'rare',rules),20);
assert.equal(specificFindDC(15,'exotic',rules),25);
assert.equal(rarityGatherDC('common',rules),12);
assert.equal(rarityGatherDC('rare',rules),17);
assert.equal(rarityGatherDC('exotic',rules),22);
const small=herbs.filter(x=>x.biomes.includes('Tundra')&&x.rarity==='common');
assert.equal(discoveredTier(25,15,small,'Tundra'),'common','no exotic in table falls back');
assert.throws(()=>discoveryTable(herbs,'Tundra','legendary'),/rarity/);
assert.throws(()=>specificFindDC(15,'legendary',rules),/rarity/);
assert.equal(validateRules({gathering:{dc:19}}).gathering.findDC,19,'migrate legacy biome DC');
assert.throws(()=>validateRules({gathering:{rareMargin:10,exoticMargin:5}}),/Exotic discovery/);
assert.throws(()=>validateRules({gathering:{gatherDC:{common:20,rare:10}}}),/Gathering DC/);
assert.throws(()=>validateRules({gathering:{specificBonus:{common:10,rare:3}}}),/Specific search/);
let captured=[];
const actor={
 async rollSkill(config,opts,message){captured.push({config,opts,message});return [{total:21}]}
};
assert.equal(natureEligibility(actor).ok,true);
assert.equal(natureEligibility({}).ok,false);
assert.equal((await rollNatureHerbs(actor,15,{reason:'Find Herbs'})).total,21);
assert.equal(captured[0].config.skill,'nat');
assert.equal(captured[0].config.disadvantage,undefined);
assert.equal((await rollNatureHerbs(actor,22,{disadvantage:true,reason:'Gather Rimeberry'})).total,21);
assert.equal(captured[1].config.disadvantage,true);
assert.equal(captured[1].config.rolls[0].options.advantageMode,-1);
assert.match(captured[1].message.data.flavor,/Disadvantage/);
globalThis.foundry={utils:{escapeHTML:x=>String(x)}};
globalThis.game={user:{isGM:true}};
const {gatherView,gatherSetupView,gatherAction}=await import('../scripts/gathering-ui.mjs');
const state={found:null};
const app={
 gatherBiome:'Tundra',gatherFindMode:'random',gatherMethod:'nature',
 gatherTableTier:'rare',gatherFound:null,
 actor:{id:'a',getFlag:()=>state.found},
 services:{
  herbs,herbRegistry:registry,
  rules:()=>defaultRules(),
  gatherConfig:()=>({biomeDC:{Tundra:18},herbs:{}}),
  herbalismEligibility:()=>({ok:false,errors:['No kit']}),
  natureEligibility:()=>({ok:true,errors:[]}),
  async submit(payload){
   if(payload.mode==='find'){state.found={id:one.id,biome:'Tundra',name:'Rimeberry',rarity:'common'};
    return {message:'Found Rimeberry',found:state.found};}
   state.found=null;return 'Gathered one Rimeberry.';
  }
 }
};
const html=gatherView(app);
assert(html.includes('Find Herbs (Nature)')&&html.includes('DC 18'));
assert(html.includes('DC 23')&&html.includes('DC 28'));
assert(html.includes('data-gather-method')&&html.includes('data-gather-mode'));
app.gatherFindMode='specific';
assert(gatherView(app).includes('data-gather-herb'),'specific selector is rendered only for targeted discovery');
app.gatherFindMode='random';
assert(html.includes('disadvantage'));
assert(html.includes('probabilities')||html.includes('Probabilities'));
assert(html.includes('data-action="gather-roll" disabled'),'cannot gather without discovered herb');
await gatherAction(app,'gather-find');
assert.equal(app.gatherFound.name,'Rimeberry');
assert(!gatherView(app).includes('data-action="gather-roll" disabled'),'Nature harvest allowed without kit');
await gatherAction(app,'gather-roll');
assert.equal(app.gatherFound,null);
const gm=gatherSetupView({...app,services:{...app.services,herbs}});
assert(gm.includes('Nature discovery DC'),'GM interface uses per-biome find DC');
const module=fs.readFileSync(path.join(root,'scripts/module.mjs'),'utf8');
assert(module.includes("p.mode==='find'"));
assert(module.includes("foundHerbs.set(actor.id"));
assert(module.includes("foundHerbs.delete(actor.id)"));
assert(module.includes("actor.unsetFlag(MID,'herbDiscovery')"));
assert(module.includes("p.mode==='gather'"));
assert(module.includes('rarityGatherDC(herb.rarity,policy)'));
assert(module.includes("disadvantage:true,reason:'Gather"));
console.log('Nature discovery and targeted search, rarity DC, disadvantage, one-use award UI and GM validation passed.');
