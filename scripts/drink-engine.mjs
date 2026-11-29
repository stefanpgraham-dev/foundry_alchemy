/* Drink-brewing tables from the Notion Brewing page. Pure, deterministic helpers;
   only the designated visible tool check is allowed to create a chat roll. */
export const DRINKS=Object.freeze({
 moonshine:{label:'Moonshine',hours:8,dc:20},spirits:{label:'Spirits',hours:24,dc:18},
 ale:{label:'Ale',hours:48,dc:16},mead:{label:'Mead',hours:48,dc:16},
 wine:{label:'Wine',hours:72,dc:14}
});
export const TIERS=['common','rare','exotic'];
export const CATEGORIES=['curative','poisonous','reactive'];
const durations=['1 minute','1 hour','8 hours'];
const at=(common,rare,exotic)=>[common,rare,exotic];
const effect=(limit,positive,negative,values,kind='effect')=>({limit,positive,negative,values,kind});
export const TABLES=Object.freeze({
 curative:[
 effect(6,'Regain X hit points','Take X necrotic damage',at('2d4','4d4','6d4'),'heal'),
 effect(8,'Immunity to frightened; end frightened for X','Frightened for X',durations,'frightened'),
 effect(10,'Immunity to exhaustion; remove one level for X','Gain one level of exhaustion',durations,'exhaustion'),
 effect(11,'Immunity to charmed; end charmed for X','Charmed by an NPC for X (GM discretion)',durations,'charmed'),
 effect(13,'Gain X temporary hit points','Take X damage',at('1d4','2d4','3d4'),'temp'),
 effect(14,'Immunity to poisoned; end poisoned for X','Poisoned for X',durations,'poisoned'),
 effect(15,'Advantage on Strength, Dexterity and Constitution saves for X','Disadvantage on Strength, Dexterity and Constitution saves for X',durations,'physical-saves'),
 effect(16,'Advantage on Intelligence, Wisdom and Charisma saves for X','Disadvantage on Intelligence, Wisdom and Charisma saves for X',durations,'mental-saves'),
 effect(17,'Regain X hit points at start of turn for 1 minute','Lose X hit points at start of turn for 1 minute',at('1','1d4','1d6'),'regen'),
 effect(18,'Restore X expended 1st-level spell slots','Lose X spell slots (GM adjudication)',at('1','2','3'),'slots'),
 effect(19,'Immunity to poisoned and paralyzed; end both for X','Paralyzed for X',durations,'paralyzed'),
 effect(20,'Resistance to acid, cold, fire and lightning for X','Vulnerability to acid, cold, fire and lightning for X',durations,'elemental')
 ],
 poisonous:[
 effect(4,'Bite gains X poison damage for 1 minute','Take X poison damage when casting a spell',at('2d4','3d4','4d4'),'bite'),
 effect(6,'Poison breath: deal X poison damage as bonus action for 1 minute','Take X poison damage when speaking',at('1d4','1d6','1d8'),'breath'),
 effect(9,'Resistance to poison damage for X','Poisoned for X',durations,'poison-resistance'),
 effect(10,'Spit venom (15 ft): X poison damage as bonus action for 1 minute','Take X poison damage when rolling a saving throw',at('1d6','1d8','1d12'),'spit'),
 effect(14,'Advantage on Intimidation checks for X','Disadvantage on Intimidation checks for X',durations,'intimidation'),
 effect(20,'Advantage on Strength, Dexterity and Constitution ability checks for X','Disadvantage on Strength, Dexterity and Constitution ability checks for X',durations,'physical-checks')
 ],
 reactive:[
 effect(6,'Advantage on initiative rolls for X','Speak nonsense for X',durations,'initiative'),
 effect(9,'Movement speed increases by 10 feet for X','Movement speed decreases by 10 feet for X',durations,'speed'),
 effect(10,'Melee hit deals X extra lightning damage for 1 minute','Take X lightning damage for 1 minute',at('1d4','1d6','1d8'),'lightning'),
 effect(11,'Attackers take X cold damage for 1 minute','Take X cold damage for 1 minute',at('1d4','1d6','1d8'),'ice'),
 effect(12,'Haste effect for X rounds','Prone and unable to stand for X rounds',at('1','2','3'),'haste'),
 effect(15,'Advantage on Persuasion and Deception checks for X','Disadvantage on Persuasion and Deception checks for X',durations,'social'),
 effect(17,'Gain 30 feet darkvision and 10 feet blindsense for X','Blinded for X',durations,'sight'),
 effect(18,'Gain +1 AC for X','Lose 1 AC for X',durations,'ac'),
 effect(20,'Advantage on Intelligence and Wisdom ability checks for X','Disadvantage on Intelligence and Wisdom checks; cannot concentrate for X',durations,'mental-checks')
 ]
});
export const valueFor=(entry,tier)=>entry.values[TIERS.indexOf(tier)];
export function selectEffect(category,d20){
 if(!CATEGORIES.includes(category)||!Number.isInteger(d20)||d20<1||d20>20)throw Error('Invalid drink effect selection.');
 return TABLES[category].find(e=>d20<=e.limit);
}
export const identifyDC=tier=>({common:12,rare:14,exotic:16})[tier];
export const reduceTier=tier=>TIERS[Math.max(0,TIERS.indexOf(tier)-1)];
export const saveModifier=total=>total<0?4:total<=10?0:total<=18?-1:total<=20?-2:-3;
export function validatedSelections(selections){
 if(!Array.isArray(selections)||selections.length<1||selections.length>3)throw Error('Choose one to three reagent categories.');
 const seen=new Set();
 return selections.map(row=>{
  const category=String(row?.category||''),tier=String(row?.tier||''),quantity=Number(row?.quantity);
  if(!CATEGORIES.includes(category)||!TIERS.includes(tier)||![1,2].includes(quantity)||seen.has(category))
   throw Error('Choose a category only once with one or two identical-tier reagents.');
  seen.add(category);
  return {category,tier,quantity,boost:['positive','negative'].includes(row.boost)?row.boost:'positive'};
 });
}
export function doseCount(dice){
 if(!Array.isArray(dice)||dice.length<1||dice.some(n=>!Number.isInteger(n)||n<1||n>5))throw Error('Invalid dose dice.');
 return Math.max(...dice);
}
export function drinkDescription(drink,{identifiedOnly=true}={}){
 return drink.effects.flatMap(x=>[
  x.positive.positive.replace('X',valueFor(x.positive,x.tier)),
  ...(!identifiedOnly||x.identified?[x.negative.negative.replace('X',valueFor(x.negative,x.negativeTier))]:[])
 ]).join('; ');
}
