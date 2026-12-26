// A depth pass reads only positions/indices, world matrices and placement
// transforms. Material IDs and visible draw order can change when a mirror
// refreshes without invalidating the shadow. Compare the actual GPU inputs.
function unchanged(previous,offset,values,start) {
  for(let k=0;k<16;k++)if(previous[offset+k]!==values[start+k])return false;
  return true;
}
function changed(entry,item,model,placements) {
  if(!entry || entry.mesh!==item.mesh || entry.version!==item.mesh.depthVersion ||
      entry.start!==item.start || entry.count!==item.count || entry.instances!==item.instances ||
      !unchanged(entry.model,0,model,0)) return true;
  for(let i=0;i<item.instances;i++){
    if(!unchanged(entry.transforms,i*20,placements,(item.first+i)*20))return true;
  }
  return false;
}

export function shadowCache() {
  const previous=[],layers=[];
  let version=0,deformed=false;
  function track(items,placements) {
    let dirty=deformed || previous.length!==items.length;
    // Magnetic displacement happens after vertex upload in the caster shader.
    deformed=items.some(item=>item.kind===4);
    if(deformed){
      previous.length=0;
      version++;
      return;
    }
    for(let i=0;i<items.length;i++){
      const item=items[i],model=item.model;
      if(!changed(previous[i],item,model,placements))continue;
      const {mesh,start,count,instances,first}=item;
      previous[i]={mesh,start,count,instances,version:mesh.depthVersion,
        model:model.slice(),transforms:placements.slice(first*20,(first+instances)*20)};
      dirty=true;
    }
    previous.length=items.length;
    if(dirty)version++;
  }
  function needsDraw(layer,words) {
    const start=32+16*layer;
    const last=layers[layer];
    if(last?.version===version && unchanged(last.matrix,0,words,start))return false;
    layers[layer]={version,matrix:words.slice(start,start+16)};
    return true;
  }
  return {track,needsDraw};
}
