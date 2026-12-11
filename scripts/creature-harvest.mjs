import {refreshCatalogue,refreshSummary} from './catalogue-refresh.mjs';
/* GM-authoritative monster harvesting and shared raw-material Item template output. */
import {CREATURE_TYPES,CATEGORIES,SIZES,defaultCreatureConfig,validateCreatureConfig,checkCreature,creatureRarity,creatureYield,materialName,materialKey} from './creature-engine.mjs';
import {applyInventory,template} from './inventory.mjs';
const MID='alchemy-workbench';
const esc=value=>foundry.utils.escapeHTML(String(value??''));
const tidy=value=>String(value||'').toLowerCase().replace(/[^a-z0-9]/g,'');
const toolName=item=>item?.type==='tool'&&Number(item.system?.quantity??1)>0&&/monster.?harvest(?:ing)?.?tools?|monster.?harvester.?tools?/i.test(item.name||'');
const profValue=data=>Number(data?.prof?.multiplier??data?.prof?.value??data?.value??data?.proficiency??0)||(data?.prof?.hasProficiency?1:0);
function skillProf(actor,key){
 const data=actor?.system?.skills?.[key]||{};
 return profValue(data)>=1||data?.prof?.hasProficiency===true||data?.proficient===true;
}
export function harvestEligibility(actor){
 const items=Array.from(actor?.items||[]),item=items.find(toolName);
 const tools=actor?.system?.tools||{};
 const key=Object.keys(tools).find(k=>/monster.*harvest|harvest.*monster|^harvest$/i.test(k+' '+(tools[k]?.label||'')+' '+(tools[k]?.name||'')))||null;
 const trained=key&&profValue(tools[key])>=1;
 const fallbackProficiency=item?.system?.proficient?.multiplier||item?.system?.proficiencyMultiplier||item?.system?.proficient?.value;
 const validTool=Boolean(item&&(trained||Number(fallbackProficiency)>=1)&&typeof actor?.rollToolCheck==='function');
 return {item,toolKey:key||'harvest',validTool,med:skillProf(actor,'med')&&typeof actor?.rollSkill==='function',
  sur:skillProf(actor,'sur')&&typeof actor?.rollSkill==='function',
  errors:validTool||skillProf(actor,'med')||skillProf(actor,'sur')?[]:['Requires Monster Harvesting Tools proficiency or trained Medicine / Survival.']};
}
async function nativeHarvestRoll(actor,dc,method){
 const e=harvestEligibility(actor);
 if(method==='tool'&&!e.validTool)throw Error('Carry a proficient Monster Harvesting Tools Item to harvest normally.');
 if(method==='med'&&!e.med||method==='sur'&&!e.sur)throw Error('Medicine or Survival proficiency is required for this harvesting method.');
 let result;
 if(method==='tool')result=await actor.rollToolCheck({tool:e.toolKey,ability:'int',item:e.item,target:dc},{configure:false},{
  create:true,data:{flavor:'Alchemy · Intelligence (Monster Harvesting Tools) · DC '+dc}});
 else result=await actor.rollSkill({skill:method,disadvantage:true,advantage:false,target:dc,
  rolls:[{options:{advantageMode:-1,disadvantage:true}}]},{configure:false},{
  create:true,data:{flavor:'Alchemy · '+(method==='med'?'Medicine':'Survival')+' harvesting · Disadvantage · DC '+dc}});
 const roll=Array.isArray(result)?result[0]:result?.rolls?.[0]||result;
 if(!Number.isFinite(Number(roll?.total)))throw Error('Creature harvesting check was cancelled.');
 return Number(roll.total);
}
export const creatureConfig=()=>validateCreatureConfig(game.settings.get(MID,'creatureHarvestConfig')||{});
export async function saveCreatureConfig(data){
 if(!game.user?.isGM)throw Error('GM only.');
 const valid=validateCreatureConfig(data);
 await game.settings.set(MID,'creatureHarvestConfig',valid);return valid;
}
export async function createCreatureTemplates(refreshDirectories,removeCustom=false){
 if(!game.user?.isGM)throw Error('GM only.');
 const cfg=creatureConfig(),source=game.settings.get(MID,'directoryConfig')||{};
 const folder=game.folders?.get(source.creatureFolderId);
 if(folder&&[source.herbFolderId,source.cookingFolderId,source.reagentFolderId,source.potionFolderId].includes(folder.id))throw Error('Configure a dedicated Creature Material folder before refreshing.');
 if(!folder||folder.type!=='Item')throw Error('Configure a dedicated Creature Material World Item folder before refreshing.');
 const map=game.settings.get(MID,'mappings')||{};
 for(const tier of ['common','rare','exotic'])for(const category of CATEGORIES){
  if(!await template(map.reagents?.[tier+'_'+category]))throw Error('Map all nine reagent Items and refresh sources before generating tissue templates.');
 }
 const templates=[];
 for(const type of CREATURE_TYPES){
  if(!cfg.enabledTypes[type]||!cfg.properties[type]?.length)continue;
  for(const tier of ['common','rare','exotic']){
   const name=materialName(type,tier);
   const props=cfg.properties[type]||[];
   const keys=props.map(category=>tier+'_'+category);
   const description='<p>Raw alchemical material from a '+esc(type)+' creature. Prepare one unit into one matching reagent.</p><p>Available reagent properties:</p><ul>'+
    keys.map(key=>'<li>@UUID['+map.reagents[key]+']{'+esc(key.replace('_',' '))+'}</li>').join('')+'</ul>';
   const data={name,type:'loot',img:'icons/commodities/biological/organ-heart-red.webp',folder:folder.id,
    system:{quantity:1,rarity:tier==='exotic'?'veryRare':tier,description:{value:description}},
    flags:{[MID]:{alchemyTier:tier,materialKind:'creature',creatureType:type,materialKey:materialKey(type,tier)}}};
   templates.push({id:materialKey(type,tier),data});
  }
 }
 const names=new Map(templates.map(t=>[t.data.name,t.id]));
 const result=await refreshCatalogue({folderId:folder.id,templates,identity:i=>i.getFlag?.(MID,'materialKey')||names.get(i.name),managed:i=>Boolean(i.getFlag?.(MID,'materialKind')==='creature'),removeCustom,label:'creature materials'});
 if(!result.cancelled)await refreshDirectories(source);
 return refreshSummary(result);
}
// Player requests use a real scene Token and authoritative NPC statistics.
export function playerHarvestSource(doc,user,activeSceneId){
 const sceneId=user?.viewedScene?.id||user?.viewedScene||activeSceneId;
 if(!doc||doc.documentName!=='Token'||doc.parent?.id!==sceneId||doc.hidden||!sceneId||doc.actor?.type!=='npc')
  throw Error('Target a visible NPC token on your current scene.');
 const npc=doc.actor,hp=npc.system?.attributes?.hp;
 const defeatedCombatant=Boolean(globalThis.game?.combats?.contents?.some(c=>c.scene?.id===sceneId&&Array.from(c.combatants||[]).some(b=>b.tokenId===doc.id&&b.defeated)));
 const defeated=Boolean(defeatedCombatant||npc.statuses?.has?.('dead')||npc.statuses?.has?.('defeated')||
  (Number(hp?.max)>0&&hp?.value!=null&&Number(hp.value)<=0));
 if(!defeated)throw Error('The target must be defeated before harvesting. Ask the GM for exceptions.');
 const details=npc.system?.details||{};
 const type=String(details.type?.value||details.type||'').toLowerCase();
 const cr=Number(details.cr?.value??details.cr??details.challengeRating);
 const size=String(npc.system?.traits?.size||details.size||'');
 if(!CREATURE_TYPES.includes(type)||!SIZES.includes(size)||!Number.isFinite(cr))
  throw Error('The creature needs a valid type, challenge rating and size. Ask the GM to harvest it manually.');
 return {type,cr,size,bonus:0};
}
const harvestingSources=new Set();
export async function performCreatureHarvest(actor,p,mappings,herbs,sender=game.user){
 if(game.settings.get(MID,'creatureHarvestEnabled')===false)throw Error('Creature harvesting is disabled.');
 if(!sender)throw Error('Unknown harvesting user.');
 const sourceUuid=p.sourceUuid?String(p.sourceUuid):null;
 const sourceDoc=sourceUuid?await fromUuid(sourceUuid):null;
 if(sourceUuid&&!sourceDoc)throw Error('The creature source is no longer available.');
 if(sourceDoc){
  const npc=sourceDoc.documentName==='Actor'?sourceDoc:sourceDoc.documentName==='Token'?sourceDoc.actor:null;
  if(!npc?.system||npc.type!=='npc')throw Error('A valid NPC Actor or Token is required.');
 }
 const details=sender.isGM?{type:String(p.type),cr:Number(p.cr),size:String(p.size),bonus:Number(p.bonus||0)}:playerHarvestSource(sourceDoc,sender,game.scenes?.active?.id);
 // Lock the resolved source UUID, not the requesting character, so two
 // players cannot harvest the same corpse concurrently.
 const key=sourceDoc?.uuid;
 if(key&&harvestingSources.has(key))throw Error('This creature is already being harvested.');
 if(key)harvestingSources.add(key);
 try{
  if(sourceDoc?.getFlag?.(MID,'creatureHarvested'))throw Error('This creature was already harvested. Ask the GM to reset it if appropriate.');
  return await resolveCreatureHarvest(actor,p,mappings,herbs,sourceDoc,details);
 }finally{if(key)harvestingSources.delete(key);}
}
async function resolveCreatureHarvest(actor,p,mappings,herbs,sourceDoc,details){
 const cfg=creatureConfig(),{type,cr,size,bonus}=details;
 const band=checkCreature(type,cr,size,cfg);
 if(!Number.isInteger(bonus)||Math.abs(bonus)>20)throw Error('Situational bonus must be from -20 to +20.');
 const method=String(p.method||'tool');if(!['tool','med','sur'].includes(method))throw Error('Choose a valid harvesting method.');
 const dc=Math.max(1,band.dc);
 // Reject unavailable methods before recording the corpse as spent.
 const eligible=harvestEligibility(actor);
 if(method==='tool'&&!eligible.validTool||method==='med'&&!eligible.med||method==='sur'&&!eligible.sur)
  throw Error('The selected harvesting method requires an appropriate proficiency and carried tool where applicable.');
 // Resolve template before consuming a harvest attempt or rolling any dice.
 const expected=['common','rare','exotic'].map(tier=>({tier,name:materialName(type,tier)}));
 const materials=expected.map(row=>herbs.find(h=>h.name===row.name&&h.rarity===row.tier&&h.materialType===type)||
  herbs.find(h=>h.materialType===type&&h.rarity===row.tier));
 if(materials.some(x=>!x))throw Error('Creature material templates are missing. GM: Refresh from Module in Creature Harvesting setup.');
 if(sourceDoc)await sourceDoc.setFlag(MID,'creatureHarvested',{by:actor.id,at:game.time.worldTime});
 let result;
 try{result=await nativeHarvestRoll(actor,dc,method);}
 catch(error){if(sourceDoc)await sourceDoc.unsetFlag(MID,'creatureHarvested');throw error;}
 const qty=creatureYield(result+bonus,dc,size,cfg);
 if(!qty){
  await ChatMessage.create({speaker:ChatMessage.getSpeaker({actor}),content:'<p>Creature harvesting failed: '+esc(type)+'. Check '+result+(bonus?' ('+(result+bonus)+' modified)':'')+' vs DC '+dc+'. No material recovered.</p>'});
  return 'No material harvested.';
 }
 const die=await new Roll('1d10000').evaluate(); // Internal rarity decision stays silent.
 const rarity=creatureRarity(Number(die.total),band);
 const material=materials[(['common','rare','exotic']).indexOf(rarity)];
 await applyInventory(actor,[],[{kind:'herb',id:material.id,quantity:qty}],mappings);
 await ChatMessage.create({speaker:ChatMessage.getSpeaker({actor}),content:'<p><strong>Creature harvesting:</strong> '+esc(qty)+' × '+esc(material.name)+' recovered. Check '+result+(bonus?' ('+(result+bonus)+' modified)':'')+' vs DC '+dc+'.</p>'});
 return 'Harvested '+qty+' × '+material.name+'.';
}

/** A GM can explicitly release an exhausted token/actor for another attempt. */
export async function resetCreatureHarvest(sourceUuid){
 if(!game.user?.isGM)throw Error('GM only.');
 if(!sourceUuid)throw Error('Drop a creature before clearing its harvested flag.');
 const doc=await fromUuid(String(sourceUuid));
 const actor=doc?.documentName==='Actor'?doc:doc?.actor;
 if(!actor||actor.type!=='npc')throw Error('Invalid NPC source.');
 if(harvestingSources.has(doc.uuid))throw Error('A harvest is in progress.');
 await doc.unsetFlag(MID,'creatureHarvested');
 return actor.name+' is eligible for another harvesting attempt.';
}
