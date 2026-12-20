// One root covers 819.2 mm. Keys encode a quadtree path on the pot's
// surface. The field itself is evaluated in metres, independent of the lens.
export const FIELD_LEVELS = 12;
export const FIRST_GRAIN = 5;
export const TILE_SIDE = 16;
export const TILE_SAMPLES = TILE_SIDE ** 2;
export const GRID_SAMPLES = (TILE_SIDE+1) ** 2;
export const pitch = level => .0512 / (2 ** level);

// A level is useful only if its predecessor covers more than a pixel.
// Keep one transition band near the threshold to avoid changing the
// centre of the view for tiny fluctuations in resolution.
export function grainLimit(metresPerPixel, previous = 9) {
  let level = FIRST_GRAIN;
  while (level < FIELD_LEVELS-1 &&
      pitch(level)/metresPerPixel > (level < previous ? 1.24 : 1.55)) level++;
  return level;
}

function tile(id, level, x, z) {
  const step = pitch(level);
  return {id, level, x, z, step, width:TILE_SIDE * step};
}

function children(parent, score) {
  const w = parent.width / 2;
  const result = [];
  for (let j = 0; j < 4; j++) {
    const t = tile(4*parent.id + j, parent.level + 1, parent.x+(j%2)*w, parent.z+(j>>1)*w);
    const dx = Math.max(0, Math.abs(t.x + w/2) - w/2) / .165;
    const dz = Math.max(0, Math.abs(t.z + w/2) - w/2) / .115;
    if (dx*dx+dz*dz > 1) continue;
    t.score = score(t);
    if (t.score > 0) result.push(t);
  }
  return result;
}

// A max heap refines the most undersampled visible tile first. A breadth
// first queue would exhaust the budget on the periphery of a 4K frame.
function enqueue(heap,t,last) {
  if (t.level>=last || t.score<=1) return;
  let i=heap.length;
  while (i) {
    const parent=(i-1)>>1;
    if (heap[parent].score>=t.score) break;
    heap[i]=heap[parent];
    i=parent;
  }
  heap[i]=t;
}

function pop(heap) {
  const top=heap[0], end=heap.pop();
  if (heap.length) {
    let i=0;
    while (2*i+1<heap.length) {
      let j=2*i+1;
      if (j+1<heap.length && heap[j+1].score>heap[j].score) j++;
      if (heap[j].score<=end.score) break;
      heap[i]=heap[j];
      i=j;
    }
    heap[i]=end;
  }
  return top;
}

// Keep all visible ancestors pinned and reserve complete sibling groups.
export function selectTiles(score, capacity, first=0, last=FIELD_LEVELS-1) {
  const half = TILE_SIDE * pitch(0) / 2;
  const root = tile(1, 0, -half, -half);
  root.score = score(root);
  const tiles = new Map();
  if (!(root.score > 0)) return tiles;
  const heap=[];
  // Traverse the inexpensive coarse nodes for culling, but never
  // allocate cache slots or run compute for mesh-only levels.
  let roots=[root];
  for (let n=0; n<first; n++) roots=roots.flatMap(t=>children(t,score));
  if (roots.length>capacity) roots.sort((a,b)=>b.score-a.score).splice(capacity);
  tiles.roots=roots;
  for (const t of roots) {
    tiles.set(t.id,t);
    enqueue(heap,t,last);
  }
  while (heap.length && tiles.size<capacity) {
    const t=pop(heap);
    const group=children(t,score);
    if (!group.length || tiles.size+group.length > capacity) continue;
    t.children=group;
    for (const child of group) {
      tiles.set(child.id,child);
      enqueue(heap,child,last);
    }
  }
  return tiles;
}

// Select a covering cut. A queued or abandoned child cannot punch a hole
// through its parent while compute results are in flight.
export function visibleTiles(plan, cache) {
  const result = [];
  function visit(t) {
    if (!cache.has(t.id)) return;
    if (t.children?.every(c=>cache.has(c.id))) t.children.forEach(visit);
    else result.push(t);
  }
  if (plan.roots) plan.roots.forEach(visit);
  else if (plan.size) visit(plan.get(1));
  return result;
}

// Slots in the WebGL vertex buffer never move. Camera changes affect a
// compact list of indices. Reuse old tiles after a reversal until evicted.
export function fieldCache(capacity) {
  const slots = new Map();
  let plan = new Map(), free = [], pending = [];
  function select(next) {
    plan = next;
    pending = [];
    for (const t of plan.values()) {
      if (!slots.has(t.id)) pending.push(t);
    }
    free = Array.from(slots.keys()).filter(k=>!plan.has(k));
    free.reverse();
  }
  function store(batch, write) {
    batch.forEach((t,i)=>{
      if (!plan.has(t.id) || slots.has(t.id)) return;
      let slot = slots.size;
      if (slot === capacity) {
        const victim = free.pop();
        slot = slots.get(victim);
        slots.delete(victim);
      }
      write(slot,t,i);
      slots.set(t.id,slot);
    });
    pending = pending.filter(t=>!slots.has(t.id));
  }
  return {select,store,slots, get pending(){return pending;}, visible:()=>visibleTiles(plan,slots)};
}
