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
console.log('Drink brewing rules and effect-table tests passed.');
