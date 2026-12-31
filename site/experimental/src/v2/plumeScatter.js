// Secondary scattering in a thin illuminated smoke column. Use the
// compact split from Mykhailo Moroz, Fast real-time volumetric fog caustics
// https://michaelmoroz.github.io/Fast-Real-Time-Volumetric-Fog-Caustics-R3V/
//
// A straight slice of lit smoke acts locally like a line of emitters.
// Integrating inverse square along the line gives pi/h. Isotropic return
// divides by 4*pi. We factor out incident light so the shader can use
// the shadow and colour at each parcel, including a newly moved light.
const cell=.016, layers=112, rings=32;
export const blurRadius=3*cell;

export function blurredBeam(h,r=blurRadius) {
  if(h>=r) return 1/h;
  const u=h*h/(r*r);
  return (3.75+u*(2.25*u-5))/r;
}

// Cylindrical grid around the current centreline. Only the broad field
// is sampled from the grid. The compact residual restores the core even
// when it is narrower than a cell. No history remains after a gust.
export class PlumeScatter {
  constructor() {
    // A millimetre-wide core can move tens of centimetres. Keep the
    // moments in double precision until the centroid is subtracted.
    this.mass=new Float64Array(layers);
    this.x=new Float64Array(layers);
    this.z=new Float64Array(layers);
    this.width2=new Float64Array(layers);
    this.light=new Float32Array(layers*rings);
  }

  deposit(k,x,z,r2,m) {
    this.mass[k]+=m;
    this.x[k]+=m*x;
    this.z[k]+=m*z;
    this.width2[k]+=m*(x*x+z*z+.25*r2);
  }

  build(smoke,source) {
    const {positions:p,sizes,opacity,live}=smoke;
    const {mass,x,z,width2,light}=this;
    mass.fill(0);
    x.fill(0);
    z.fill(0);
    width2.fill(0);
    for(let i=0;i<live;i++) {
      const h=(p[3*i+1]-source.y)/cell;
      if(h<0 || h>=layers-1) continue;
      const k=Math.floor(h),f=h-k;
      const dx=p[3*i]-source.x,dz=p[3*i+2]-source.z;
      // Projected extinction area of this parcel, independent of LOD.
      const r2=sizes[i]*sizes[i],m=Math.PI/3*opacity[i]*r2;
      this.deposit(k,dx,dz,r2,m*(1-f));
      this.deposit(k+1,dx,dz,r2,m*f);
    }
    for(let k=0;k<layers;k++) {
      if(!mass[k]) continue;
      x[k]/=mass[k];
      z[k]/=mass[k];
      width2[k]=Math.max(1e-6,width2[k]/mass[k]-x[k]*x[k]-z[k]*z[k]);
      const strength=mass[k]/(4*cell);
      for(let j=0;j<rings;j++) {
        const distance=Math.sqrt(j*j*cell*cell+width2[k]);
        light[k*rings+j]=strength*blurredBeam(distance);
      }
    }
  }

  sample(k,x,z) {
    if(!this.mass[k]) return 0;
    const dx=x-this.x[k],dz=z-this.z[k];
    const d2=dx*dx+dz*dz;
    const radius=Math.sqrt(d2)/cell;
    if(radius>=rings-1) return 0;
    const j=Math.floor(radius),i=k*rings+j;
    const broad=this.light[i]+(radius-j)*(this.light[i+1]-this.light[i]);
    const h=Math.sqrt(d2+this.width2[k]);
    const residual=h<blurRadius ? this.mass[k]/(4*cell)*(1/h-blurredBeam(h)) : 0;
    return Math.max(0,broad+residual)*Math.min(1,rings-1-radius);
  }

  resolve(smoke,source) {
    this.build(smoke,source);
    const {positions:p,secondary,live}=smoke;
    for(let i=0;i<live;i++) {
      const h=(p[3*i+1]-source.y)/cell;
      secondary[i]=0;
      if(h<0 || h>=layers-1) continue;
      const k=Math.floor(h),f=h-k;
      const x=p[3*i]-source.x,z=p[3*i+2]-source.z;
      // The line-source approximation fails where a puff folds over
      // itself. Bound the second interaction to a fraction of the first.
      const power=(1-f)*this.sample(k,x,z)+f*this.sample(k+1,x,z);
      secondary[i]=Math.min(.22,power)*Math.min(1,layers-1-h);
    }
  }
}
