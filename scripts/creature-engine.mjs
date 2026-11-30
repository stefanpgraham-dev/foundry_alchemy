/* Generic Wraeclast creature material harvesting. No named-monster assumptions. */
export const CREATURE_TYPES=Object.freeze(['aberration','beast','celestial','construct','dragon','elemental','fey','fiend','giant','humanoid','monstrosity','ooze','plant','undead']);
export const CATEGORIES=Object.freeze(['curative','poisonous','reactive']);
export const SIZES=Object.freeze(['tiny','sm','med','lg','huge','grg']);
export const SIZE_CAPS=Object.freeze({tiny:1,sm:1,med:2,lg:3,huge:5,grg:8});
export const CR_BANDS=Object.freeze([
 {min:0,max:2,dc:10,common:95,rare:5,exotic:0},
 {min:3,max:4,dc:12,common:75,rare:25,exotic:0},
 {min:5,max:6,dc:14,common:50,rare:45,exotic:5},
 {min:7,max:9,dc:16,common:30,rare:55,exotic:15},
 {min:10,max:12,dc:18,common:15,rare:55,exotic:30},
 {min:13,max:16,dc:20,common:5,rare:45,exotic:50},
 {min:17,max:99,dc:22,common:0,rare:25,exotic:75}
]);
const BASE={
 aberration:['poisonous','reactive'],beast:['curative','poisonous'],
 celestial:['curative','reactive'],construct:['reactive'],dragon:['poisonous','reactive'],
 elemental:['reactive'],fey:['curative','reactive'],fiend:['poisonous','reactive'],
 giant:['curative'],humanoid:['curative'],monstrosity:['curative','poisonous','reactive'],
 ooze:['poisonous','reactive'],plant:['curative','poisonous'],undead:['poisonous','reactive']
};
export const defaultCreatureConfig=()=>({
 enabledTypes:Object.fromEntries(CREATURE_TYPES.map(k=>[k,true])),
 properties:structuredClone(BASE),
 sizeCaps:{...SIZE_CAPS},
 crBands:CR_BANDS.map(x=>({...x})),
 marginStep:5
});
export function validateCreatureConfig(raw={}){
 const base=defaultCreatureConfig(),cfg=raw&&typeof raw==='object'?raw:{};
 const result={...base,properties:{},enabledTypes:{},sizeCaps:{},crBands:[],marginStep:5};
 for(const type of CREATURE_TYPES){
  const props=cfg.properties?.[type]??base.properties[type];
  if(!Array.isArray(props)||props.some(p=>!CATEGORIES.includes(p)))throw Error('Invalid reagent properties for '+type);
  result.properties[type]=[...new Set(props)];
  result.enabledTypes[type]=cfg.enabledTypes?.[type]!==false;
 }
 for(const size of SIZES){
  const n=Number(cfg.sizeCaps?.[size]??base.sizeCaps[size]);
  if(!Number.isInteger(n)||n<1||n>50)throw Error('Invalid size yield for '+size);
  result.sizeCaps[size]=n;
 }
 const bands=cfg.crBands??base.crBands;
 if(!Array.isArray(bands)||!bands.length||bands.length>30)throw Error('Invalid creature CR bands.');
 let last=-1;
 for(const source of bands){
  const b={};
  for(const k of ['min','max','dc','common','rare','exotic'])b[k]=Number(source[k]);
  if(Object.values(b).some(v=>!Number.isFinite(v))||b.min<0||b.min>last+1||b.max<b.min||b.dc<1||b.dc>40||
   ['common','rare','exotic'].some(k=>b[k]<0||b[k]>100)||b.common+b.rare+b.exotic!==100)
   throw Error('Invalid creature rarity band.');
  if(b.min!==0&&b.min!==last+1)throw Error('Creature CR bands must be continuous.');
  last=b.max;result.crBands.push(b);
 }
 if(result.crBands[0].min!==0||last<30)throw Error('Creature CR bands must cover 0–30.');
 const margin=Number(cfg.marginStep??5);
 if(!Number.isInteger(margin)||margin<1||margin>20)throw Error('Invalid harvest margin step.');
 result.marginStep=margin;
 return result;
}
export function creatureBand(cr,config=defaultCreatureConfig()){
 const n=Number(cr);
 if(!Number.isFinite(n)||n<0||n>99)throw Error('Creature CR must be from 0 to 99.');
 const band=config.crBands.find(b=>n>=b.min&&n<=b.max);
 if(!band)throw Error('No configured harvest CR band for '+n);
 return band;
}
export function creatureYield(total,dc,size,config=defaultCreatureConfig()){
 if(!Object.hasOwn(config.sizeCaps,size))throw Error('Invalid creature size.');
 if(!Number.isFinite(Number(total))||!Number.isFinite(Number(dc)))throw Error('Invalid harvest roll.');
 if(Number(total)<Number(dc))return 0;
 return Math.min(config.sizeCaps[size],1+Math.floor((Number(total)-Number(dc))/config.marginStep));
}
export function creatureRarity(roll,band){
 const n=Number(roll);
 if(!Number.isInteger(n)||n<1||n>10000)throw Error('Invalid creature rarity roll.');
 if(n<=band.common*100)return 'common';
 if(n<=(band.common+band.rare)*100)return 'rare';
 return 'exotic';
}
export const materialName=(type,tier)=>tier[0].toUpperCase()+tier.slice(1)+' '+type[0].toUpperCase()+type.slice(1)+' Tissue';
export const materialKey=(type,tier)=>'material-'+type+'-'+tier;
export function checkCreature(type,cr,size,config){
 if(!CREATURE_TYPES.includes(type)||!config.enabledTypes[type])throw Error('This creature type cannot be harvested.');
 if(!SIZES.includes(size))throw Error('Unsupported creature size.');
 if(!config.properties[type]?.length)throw Error('Creature type has no configured reagent properties.');
 return creatureBand(cr,config);
}
