import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {herbArtworkPlan,isDefaultHerbImage,bundledHerbImage,herbImageName} from '../scripts/herb-artwork.mjs';

const root=path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const registry=JSON.parse(fs.readFileSync(path.join(root,'data/herb-registry.json'),'utf8'));
const entries=registry.herbs.filter(h=>h.new);
assert.equal(registry.herbs.length,66);
assert.equal(entries.length,23,'all generated regional herb paintings retained');
assert.equal(registry.herbs.filter(h=>!h.img).length,43,'originals are not silently replaced');
for(const entry of entries){
 const src=bundledHerbImage(entry);
 assert(src.endsWith('.jpg')&&src.startsWith('modules/alchemy-workbench/assets/herbs/'));
 const file=path.join(root,src.slice('modules/alchemy-workbench/'.length));
 const bytes=fs.readFileSync(file);
 assert(bytes.length>20000&&bytes[0]===255&&bytes[1]===216&&bytes[2]===255,
   entry.name+' missing native JPEG artwork');
}
const rootItem=(id,name,img='icons/svg/item-bag.svg')=>({id,name,img,documentName:'Item'});
const example=entries.find(h=>h.name==='Rimeberry');
const oldSvg=rootItem('old',example.name,'modules/alchemy-workbench/assets/herbs/rimeberry.svg');
const blank=rootItem('blank','Bitter Frostcap','');
const custom=rootItem('custom','Voidbloom','worlds/wraeclast/custom.png');
const identical=rootItem('identical',example.name,example.img);
const oldOriginal=rootItem('original','Blazing Star','icons/svg/item-bag.svg');
const unknown=rootItem('unmatched','Nonexistent Herb','icons/svg/item-bag.svg');
const world=[oldSvg,blank,custom,identical,oldOriginal,unknown];
const safe=herbArtworkPlan(world,registry);
assert.deepEqual(safe.updates.map(x=>x.item.id).sort(),['blank','old']);
assert.deepEqual(safe.custom.map(x=>x.id),['custom']);
assert.deepEqual(safe.unbundled.map(x=>x.id),['original']);
assert.deepEqual(safe.unchanged.map(x=>x.id),['identical']);
assert.deepEqual(safe.unmatched.map(x=>x.id),['unmatched']);
assert.deepEqual(herbArtworkPlan(world,registry,{overwriteCustom:true}).updates.map(x=>x.item.id).sort(),
 ['blank','custom','old']);
assert.equal(isDefaultHerbImage('icons/svg/item-bag.svg'),true);
assert.equal(isDefaultHerbImage('worlds/wraeclast/custom.png'),false);
assert.equal(herbImageName("Siren's Blight Coral"),'sirensblightcoral');
assert.equal(bundledHerbImage({img:'https://remote.example/item.png'}),'');
console.log('23 local JPEG images, registry paths and safe GM artwork replacement tested.');
