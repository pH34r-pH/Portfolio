import { WEIR_Z } from './deskBuilder.js';
import { WeirBody } from './weirHull.js';

export const NX = 136, NZ = 20, cells = NX * NZ;
export const TROUGH_W = 1.036, TROUGH_D = .152;
export const dx = TROUGH_W / NX, dz = TROUGH_D / NZ, area = dx * dz;
export const nominal = .025, fixedDt = 1 / 240;
const clamp = (v,lo,hi) => Math.min(hi,Math.max(lo,v));
export const col = x => clamp(Math.floor((x + TROUGH_W/2) / dx), 0, NX-1);
export const row = z => clamp(Math.floor((z - WEIR_Z + TROUGH_D/2) / dz), 0, NZ-1);
export const xx = Float64Array.from({ length: NX }, (_,i) => (i+.5)*dx - TROUGH_W/2);
export const zz = Float64Array.from({ length: NZ }, (_,j) => WEIR_Z + (j+.5)*dz - TROUGH_D/2);

// Face velocities vanish normal to all four walls. A viscous boundary
// layer additionally retards the tangential component along each wall.
function drag(n,spacing) {
  return Float32Array.from({length:n}, (_,i) => {
    const dist = (Math.min(i,n-1-i)+.5)*spacing;
    return Math.exp(-fixedDt*(1.9 + 47*Math.exp(-dist/.007)));
  });
}
const along = drag(NZ,dz), across = drag(NX,dx);
const gx = 9.81 * fixedDt/dx, gz = 9.81 * fixedDt/dz;

function fraction(span, offset) {
  return span>0 ? clamp(.5 + (span-offset)/dz,0,1) : 0;
}

// Integrate the solid fraction of each column. Water can pass below
// overhanging shoulders and between the keel and the bed. h stores only
// liquid, while the pressure head also includes the displaced thickness.
export class Hydraulics {
  constructor() {
    this.body = new WeirBody();
    this.h = new Float64Array(cells);
    this.h.fill(nominal);
    this.occupied = new Float64Array(cells);
    this.level = new Float64Array(cells);
    this.change = new Float64Array(cells);
    this.u = new Float32Array(cells);
    this.w = new Float32Array(cells);
    this.energy = new Float32Array(cells);
    this.solidMask = new Uint8Array(cells);
    this.stone = null;
    this.initial = this.displaced = this.entryRate = 0;
  }

  immerse(start, end) {
    const { occupied, h, body, solidMask } = this;
    let residual = 0, fluid = 0, open = 0, solid = 0;
    for (let i=start; i<=end; i++) {
      const span = body.column(xx[i],nominal);
      for (let j=0; j<NZ; j++) {
        const k = j*NX+i, offset = Math.abs(zz[j]-WEIR_Z), side = j < NZ/2 ? 0 : 1;
        let depth = 0;
        for (let a=side; a<8; a+=2) depth += fraction(span[a],offset) * nominal/4;
        solidMask[k] = offset < span[8+side];
        const before = h[k];
        h[k] = Math.max(0, before + occupied[k] - depth);
        solid += depth;
        occupied[k] = depth;
        residual += before-h[k];
        fluid += h[k];
        if (!solidMask[k]) open++;
      }
    }
    this.entryRate = Math.max(0, (solid*area-this.displaced)/fixedDt);
    this.displaced = solid*area;
    if (this.stone === null) {
      this.initial = cells*nominal*area-this.displaced;
      this.entryRate = 0;
      return null;
    }
    return { scale: Math.min(1,1+residual/Math.max(fluid,1e-12)), fill: Math.max(0,residual)/open };
  }

  moveStone(next, speed=0, rollSpeed=speed) {
    const { body, h, occupied, solidMask, u, w } = this;
    const old = body.x, roll = body.roll, lift = body.lift;
    body.advance(fixedDt,next,rollSpeed);
    this.entryRate = 0;
    if (old === body.x && roll === body.roll && lift === body.lift && this.stone !== null) return;
    const start = col(Math.min(old,body.x)-.091), end = col(Math.max(old,body.x)+.091);
    const balance = this.immerse(start,end);
    this.stone = next;
    if (!balance) return;
    const push = clamp(speed,-1.6,1.6);
    const entry = clamp(-body.verticalSpeed,0,1.6);
    for (let j=0; j<NZ; j++) {
      for (let i=start; i<=end; i++) {
        const k=j*NX+i;
        h[k] = h[k]*balance.scale + (solidMask[k] ? 0 : balance.fill);
        const nx = i<NX-1 ? (occupied[k]-occupied[k+1])/nominal : 0;
        const nz = j<NZ-1 ? (occupied[k]-occupied[k+NX])/nominal : 0;
        const lead = Math.max(0,push*nx);
        u[k] += (.82*push-u[k])*lead*.38 + nx*entry*.49;
        w[k] += (.53*Math.abs(push)*Math.sign(nz)-w[k])*Math.abs(nz*push)*.18 + nz*entry*.49;
      }
    }
  }

  transport(dt, tiltX, tiltZ) {
    const { h, occupied, level, u, w, change } = this;
    change.fill(0);
    for (let k=0; k<cells; k++) level[k] = h[k]+occupied[k];
    for (let j=0; j<NZ; j++) {
      for (let i=0; i<NX; i++) {
        const k = j*NX+i;
        // Face flux is limited by the hydraulic aperture and a quarter
        // of the donor volume, including at very low water levels.
        if (i < NX-1) {
          const gradient = gx*(level[k]-level[k+1]) - dt*tiltX*.27;
          const vel = u[k] = clamp((u[k]+gradient)*along[j],-.95,.95);
          const donor = vel > 0 ? k : k+1;
          const throat = Math.max(0,level[donor]-Math.max(occupied[k],occupied[k+1]));
          const flux = clamp(vel*dt/dx,-.24,.24)*throat;
          change[k] -= flux;
          change[k+1] += flux;
        } else u[k] = 0;
        if (j < NZ-1) {
          const gradient = gz*(level[k]-level[k+NX]) - dt*tiltZ*.27;
          const vel = w[k] = clamp((w[k]+gradient)*across[i],-.95,.95);
          const donor = vel > 0 ? k : k+NX;
          const throat = Math.max(0,level[donor]-Math.max(occupied[k],occupied[k+NX]));
          const flux = clamp(vel*dt/dz,-.24,.24)*throat;
          change[k] -= flux;
          change[k+NX] += flux;
        } else w[k] = 0;
      }
    }
  }
}
