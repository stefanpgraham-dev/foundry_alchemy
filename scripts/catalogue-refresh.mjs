// Only World Item templates in the exact configured directory are managed.
// Explicit custom removal is off by default. Never touch embedded actor Items or packs.
export async function refreshCatalogue({folderId,templates,identity,managed=identity,removeCustom=false,label='catalogue',onUpdate}){
 if(!game.user?.isGM)throw Error('GM only.');
 const folder=game.folders?.get(folderId);
 if(!folder||folder.type!=='Item')throw Error('Configure a World Item folder first.');
 const existing=(game.items?.contents||[]).filter(i=>i.folder?.id===folderId&&!i.parent);
 const expected=new Map(templates.map(t=>[t.id,t.data]));
 if(!expected.size)throw Error('No bundled templates available; refusing to clear the directory.');
 const kept=new Set(),updates=[],creates=[],deletes=[];
 for(const item of existing){
  const id=identity(item);
  if(expected.has(id)&&!kept.has(id)){
   kept.add(id);updates.push([item,expected.get(id)]);
  }else if(managed(item)||removeCustom)deletes.push(item);
 }
 for(const [id,data] of expected)if(!kept.has(id))creates.push(data);
 if(deletes.length){
  const esc=s=>foundry.utils.escapeHTML(String(s));
  const yes=await foundry.applications.api.DialogV2.confirm({window:{title:'Refresh '+label},content:'<p>Remove '+deletes.length+' World Item template(s) from '+esc(folder.name)+'? Character inventory and compendiums are not deleted.</p><ul>'+deletes.map(i=>'<li>'+esc(i.name)+'</li>').join('')+'</ul>',yes:{label:'Refresh and remove'},no:{label:'Cancel'},rejectClose:false});
  if(!yes)return {cancelled:true,created:[],updated:[],deleted:[]};
 }
 for(const [item,data] of updates){
  const patch=structuredClone(data);
  delete patch.type;delete patch.folder;delete patch._id;delete patch.ownership;
  if(onUpdate)await onUpdate(item,patch);
  await item.update(patch);
 }
 const created=creates.length?await Item.createDocuments(creates):[];
 if(deletes.length)await Item.deleteDocuments(deletes.map(i=>i.id));
 return {created,updated:updates.map(([item])=>item),deleted:deletes};
}
export function refreshSummary(result){
 return result.cancelled?'Refresh cancelled.':result.created.length+' created, '+result.updated.length+' updated, '+result.deleted.length+' removed.';
}
