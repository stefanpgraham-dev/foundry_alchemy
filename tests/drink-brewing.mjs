import assert from 'node:assert/strict';
import {DRINKS,CATEGORIES,TIERS,TABLES,selectEffect,identifyDC,reduceTier,saveModifier,validatedSelections,doseCount,valueFor} from '../scripts/drink-engine.mjs';
assert.deepEqual(Object.keys(DRINKS),['moonshine','spirits','ale','mead','wine']);
assert.equal(DRINKS.moonshine.dc,20);
assert.equal(DRINKS.wine.hours,72);
assert.deepEqual(CATEGORIES,['curative','poisonous','reactive']);
assert.deepEqual(TIERS,['common','rare','exotic']);
for(const category of CATEGORIES){
 const table=TABLES[category];
 assert.equal(table.at(-1).limit,20);
 for(let n=1;n<=20;n++){
  const selected=selectEffect(category,n);
  assert.ok(selected);
  assert.equal(selected.values.length,3);
  assert.ok(valueFor(selected,'rare'));
 }
 for(let n=1;n<table.length;n++)assert.ok(table[n].limit>table[n-1].limit);
}
assert.equal(identifyDC('common'),12);
assert.equal(identifyDC('rare'),14);
assert.equal(identifyDC('exotic'),16);
assert.equal(reduceTier('common'),'common');
assert.equal(reduceTier('exotic'),'rare');
assert.equal(reduceTier('rare'),'common');
assert.equal(saveModifier(-1),4);
assert.equal(saveModifier(0),0);
assert.equal(saveModifier(10),0);
assert.equal(saveModifier(11),-1);
assert.equal(saveModifier(18),-1);
assert.equal(saveModifier(19),-2);
assert.equal(saveModifier(20),-2);
assert.equal(saveModifier(21),-3);
assert.equal(doseCount([1,5,2]),5);
assert.throws(()=>doseCount([0]));
assert.throws(()=>doseCount([]));
assert.throws(()=>selectEffect('curative',21));
assert.throws(()=>validatedSelections([]));
assert.throws(()=>validatedSelections([{category:'curative',tier:'common',quantity:3}]));
assert.throws(()=>validatedSelections([
 {category:'curative',tier:'common',quantity:1},
 {category:'curative',tier:'rare',quantity:1}
]));
assert.deepEqual(validatedSelections([{category:'reactive',tier:'exotic',quantity:2,boost:'negative'}]),[
 {category:'reactive',tier:'exotic',quantity:2,boost:'negative'}
]);

const {drinkItemDescription}=await import('../scripts/drink-brewing.mjs');
globalThis.foundry={utils:{escapeHTML:value=>String(value).replace(/[&<>"']/g,ch=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[ch]))}};
const chosen=[
 {category:'curative',tier:'common',quantity:2,boost:'positive'},
 {category:'reactive',tier:'rare',quantity:1,boost:'negative'}
];
const effects=[
 {category:'curative',tier:'common',negativeTier:'common',positive:TABLES.curative[0],negative:TABLES.curative[0]},
 {category:'reactive',tier:'rare',negativeTier:'common',positive:TABLES.reactive[1],negative:TABLES.reactive[1]}
];
const details=drinkItemDescription(DRINKS.moonshine,'moonshine','Test Brewer',chosen,effects,22,4);
assert.match(details,/This Moonshine has been brewed by <strong>Test Brewer<\/strong>/);
assert.match(details,/2 × common curative reagents/);
assert.match(details,/1 × rare reactive reagent/);
assert.match(details,/Regain 2d4 hit points/);
assert.match(details,/Movement speed increases by 10 feet for 1 hour/);
assert.match(details,/Take 2d4 necrotic damage/);
assert.match(details,/Movement speed decreases by 10 feet for 1 minute/);
assert.match(details,/DC 17 Constitution saving throw/);
assert.match(details,/One Constitution saving throw is made when each dose is consumed/);
const source=(await import('node:fs')).readFileSync(new URL('../scripts/drink-brewing.mjs',import.meta.url),'utf8');
const brewBlock=source.slice(source.indexOf('export async function performDrinkBrew('),source.indexOf('/* Only effects with well-defined native mechanics'));
const doseBlock=source.slice(source.indexOf('export async function performDrinkDose('));
assert.equal((brewBlock.match(/toolCheck\(/g)||[]).length,2,'one visible quality check and a per-category severity check');
assert(brewBlock.includes("{silent:true,tag:'Reduce '+row.category+' drawback'}"),'drawback severity check is silent');
assert(brewBlock.includes('severityRoll>=severityDC+5'),'reduce severity at DC +5 or above');
assert(!brewBlock.includes("tag:'Identify"),'severity check is not an identification check');
assert.equal((doseBlock.match(/rollSavingThrow\(/g)||[]).length,1,'exactly one saving throw per consumed dose');
assert(doseBlock.indexOf('rollSavingThrow(')<doseBlock.indexOf('for(const effect of data.effects)'),'single save happens before applying category drawbacks');
assert(source.includes(String.raw`/^\\d+d\\d+$/`)===false,'do not double escape variable dice regex');
assert(source.includes(String.raw`/^\d+d\d+$/`),'variable effect dice regex matches valid dice');
assert(source.includes("icons/consumables/drinks/alcohol-beer-stein-wooden-brown.webp"),'core drink icons used');

console.log('Drink brewing rules and effect-table tests passed.');
