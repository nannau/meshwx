// WX4: one text format for any weather map. Same algorithm as wx4.py; integer maths only so both agree.
const clamp=(x,a,b)=>x<a?a:x>b?b:x;
const GRIDS=[[96,72],[48,36],[90,73],[45,37],[23,19],[12,10],[12,6]],EVERY=[10,20,30,60,120,180,360,720,1440],T0=Date.UTC(2026,0,1)/60000,MAXB=94,SEEN=255;
// Grids 0 and 1 are 96x72 latitude/longitude cells, and every 2nd of them (radar). Grids 2 to 5 are HRDPS's own
// rotated 2.5 km cells: all of them, and every 2nd, 4th and 8th. Grid 6 is ECMWF's 0.25 degree open-data cells. A code only ever holds values of whole cells.
const APART=[1,2,1,2,4,8,1],HD=.0225,HX=7693.284,HY=-178.779,RAD=Math.PI/180,HP=36.0885*RAD,HL=65.305;
function toCell(la,lo){const a=la*RAD,b=(lo-HL)*RAD,y=Math.asin(Math.sin(a)*Math.sin(HP)+Math.cos(a)*Math.cos(HP)*Math.cos(b)),x=Math.atan2(Math.cos(a)*Math.sin(b),Math.cos(a)*Math.sin(HP)*Math.cos(b)-Math.sin(a)*Math.cos(HP));return[x/RAD/HD-HX,HY-y/RAD/HD]}
function fromCell(i,j){const a=(HY-j)*HD*RAD,b=(HX+i)*HD*RAD,la=Math.asin(Math.sin(a)*Math.sin(HP)-Math.cos(a)*Math.cos(HP)*Math.cos(b)),lo=Math.atan2(Math.cos(a)*Math.sin(b),Math.cos(a)*Math.sin(HP)*Math.cos(b)+Math.sin(a)*Math.cos(HP));return[la/RAD,((lo/RAD+HL+540)%360+360)%360-180]}
const B64='ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';
function model(){return{P:new Int32Array(160).fill(2048),C:new Int32Array(160).fill(2)}}
function learn(m,k,b){const c=m.C[k],d=b?m.P[k]:4096-m.P[k],s=Math.floor(2*d/(2*c+3));m.P[k]=clamp(m.P[k]+(b?-s:s),24,4072);if(c<30)m.C[k]=c+1}
function rangeOut(){let lo=0,r=0xffffffff,c=0,n=1;const o=[],m=model();
  const sh=()=>{if(lo<0xff000000||lo>0xffffffff){const k=lo>0xffffffff?1:0;o.push(c+k&255);while(--n)o.push(255+k&255);c=Math.floor(lo/16777216)&255}n++;lo=(lo%16777216)*256};
  return{m,bit(k,b){const q=(r>>>12)*m.P[k];if(b){lo+=q;r-=q}else r=q;learn(m,k,b);while(r<16777216){r*=256;sh()}return b},
    end(){for(let i=0;i<5;i++)sh();o.shift();while(o.length&&!o[o.length-1])o.pop();return o}}}
function rangeIn(d){let p=4,r=0xffffffff,v=0;for(let i=0;i<4;i++)v=v*256+(d[i]||0);const m=model();
  return{m,bit(k){const q=(r>>>12)*m.P[k],b=v>=q;if(b){v-=q;r-=q}else r=q;learn(m,k,b);while(r<16777216){r*=256;v=v*256+(d[p++]||0)}return b}}}
// counts the size (1/16 bits) of writing something, without writing it
const SIZE=Array.from({length:256},(_,i)=>Math.floor(-Math.log2((i+.5)/256)*16+.5));
function sizer(from){const m={P:from.P.slice(),C:from.C.slice()},t={m,n:0,bit(k,b){t.n+=SIZE[(b?4096-m.P[k]:m.P[k])>>4];learn(m,k,b);return b}};return t}
// One map of a piece. a: values, z: the map before it (zeros for the first), nx columns.
// how: 0 fresh, from its neighbours; 1 changes, from neighbouring changes; 2 changes, as they are; 3 same as before.
// e.bit(k,b) writes b, or ignores it and returns the bit that was read. cost: adds each cell's size.
function cells(e,a,z,nx,how,write,cost){const o=how?64:0;for(let k=0;k<a.length;k++){if(how===3){a[k]=z[k];continue}const i=k%nx,j=k>=nx,was=cost&&e.n,B=how?q=>a[q]-z[q]:q=>a[q];
  const w=i?B(k-1):j?B(k-nx):0,n=j?B(k-nx):w,nw=i&&j?B(k-nx-1):n,ne=j&&i<nx-1?B(k-nx+1):n,g=Math.max(Math.min(w,n),Math.min(Math.max(w,n),w+n-nw));
  const p=how?Math.max(0,z[k]+(how===1?g:0)):g,q=Math.abs(w-nw)+Math.abs(n-nw)+Math.abs(ne-n),t=q>3?3:q>1?2:q,c=t*2+(p?0:1);
  const d=write?a[k]-p:0;if(e.bit(o+c,d!==0)){const s=p?e.bit(o+16+c,d<0):false,m=Math.abs(d);let h=1;while(h<255&&e.bit(o+32+t*8+Math.min(h-1,7),m>h))h++;a[k]=s?p-h:p+h}else a[k]=p;
  if(cost)cost[k]+=e.n-was}}
const turn=x=>(x+24)%16-8;
function dirs(e,a,z,nx,how,write,cost){for(let k=0;k<a.length;k++){const i=k%nx,j=k>=nx,was=cost&&e.n;let p,c;
  if(how){p=z[k];c=130+(i&&a[k-1]!==z[k-1]?1:0)+(j&&a[k-nx]!==z[k-nx]?1:0)}else{p=i?a[k-1]:j?a[k-nx]:0;c=128+(j&&a[k-nx]!==p?1:0)}
  const d=write?turn(a[k]-p):0;if(e.bit(c,d!==0)){const s=e.bit(133+(how?1:0),d<0),m=Math.abs(d);let h=1;while(h<8&&e.bit(136+h,m>h))h++;a[k]=(p+(s?-h:h)+16)%16}else a[k]=p;
  if(cost)cost[k]+=e.n-was}}
// all the times of one piece, one after the other; each time is written whichever way is shortest
function pick(e,ways,f){let b=null;for(const h of ways){const t=sizer(e.m);f(t,h);if(!b||t.n<b[0])b=[t.n,h]}return b[1]}
function writeAll(e,A,D,nx,cost){const O=new Int32Array(A[0].length);A.forEach((a,k)=>{const z=k?A[k-1]:O,same=a.every((x,i)=>x===z[i]),h=same?3:pick(e,[0,1,2],(t,h)=>cells(t,a.slice(),z,nx,h,true));
  e.bit(150,h>1);e.bit(h>1?152:151,h%2===1);cells(e,a.slice(),z,nx,h,true,cost);
  if(D){const y=k?D[k-1]:O,w=pick(e,[0,1],(t,h)=>dirs(t,D[k].slice(),y,nx,h,true));e.bit(153,w===1);dirs(e,D[k].slice(),y,nx,w,true,cost)}})}
function readAll(e,n,nx,ny,withDir){let z=new Int32Array(nx*ny),y=z;const A=[],D=withDir?[]:null;for(let k=0;k<n;k++){const hi=e.bit(150),h=hi?2+(e.bit(152)?1:0):e.bit(151)?1:0,a=new Int32Array(nx*ny);cells(e,a,z,nx,h,false);A.push(z=a);
  if(D){const w=e.bit(153)?1:0,d=new Int32Array(nx*ny);dirs(e,d,y,nx,w,false);D.push(y=d)}}return[A,D]}
function crc(d){let c=0xffff;for(const b of d){c^=b<<8;for(let i=0;i<8;i++)c=c&32768?(c<<1^0x1021)&65535:c<<1&65535}return c}
function toText(h){const c=crc(h),d=[...h,c>>8,c&255];let s='';for(let i=0;i<d.length;i+=3){const v=d[i]<<16|(d[i+1]||0)<<8|(d[i+2]||0),n=Math.min(3,d.length-i)+1;for(let k=0;k<n;k++)s+=B64[v>>18-6*k&63]}return'WX4.'+s}
function fromText(s){const o=[];s=s.slice(4);for(let i=0;i<s.length;i+=4){let v=0,n=Math.min(4,s.length-i);for(let k=0;k<4;k++)v=v<<6|(k<n?B64.indexOf(s[i+k]):0);for(let k=0;k<n-1;k++)o.push(v>>16-8*k&255)}
  if(o.length<4)return null;const c=o.pop()|o.pop()<<8;return crc(o)===c?o:null}
// Which piece of the grid a message holds: columns x..x+w and rows y..y+h as one number.
const pairNo=(x,w,n)=>{let k=0;for(let i=0;i<x;i++)k+=n-i;return k+w-1},pairOf=(k,n)=>{let x=0;while(k>=n-x)k-=n-x++;return[x,k+1]},tri=n=>n*(n+1)/2;
const cut=(a,nx,[x,y,w,h])=>{const o=new Int32Array(w*h);for(let j=0;j<h;j++)for(let i=0;i<w;i++)o[j*w+i]=a[(y+j)*nx+x+i];return o};
// Split a piece into n with about equal work, always across its longer side.
function share(C,nx,r,n){if(n===1)return[r];const[x,y,w,h]=r,wide=w>=h,L=wide?w:h;if(L<2)return null;const a=n>>1,S=Array(L).fill(0);
  for(let j=0;j<h;j++)for(let i=0;i<w;i++)S[wide?i:j]+=C[(y+j)*nx+x+i];const all=S.reduce((p,q)=>p+q,0);let l=0,b=null;
  for(let c=1;c<L;c++){l+=S[c-1];const m=Math.max(l*(n-a),(all-l)*a);if(!b||m<b[0])b=[m,c]}
  const c=b[1],p=share(C,nx,wide?[x,y,c,h]:[x,y,w,c],a),q=share(C,nx,wide?[x+c,y,w-c,h]:[x,y+c,w,h-c],n-a);return p&&q&&p.concat(q)}
// f: {v,min,every,lead,g,idx:[one per time],dir?:[...],move?:[km/h,degrees towards],at?:[x,y,w,h]}: a whole grid, or the part `at` of it.
// Every message holds all the times for one piece.
const code3=g=>tri(GRIDS[g][0])*tri(GRIDS[g][1])>65536;
function encode(f,most=15){const[gx,gy]=GRIDS[f.g],[X,Y,nx,ny]=f.at||[0,0,gx,gy],low=f.idx.reduce((m,a)=>a.reduce((p,q)=>Math.min(p,q),m),1e9),A=f.idx.map(a=>Int32Array.from(a,x=>x-low)),D=f.dir&&f.dir.map(a=>Int32Array.from(a));
  const big=code3(f.g),room=MAXB-(big?14:13)-(f.move?2:0),C=Array(nx*ny).fill(0),s=sizer(model());writeAll(s,A,D,nx,C);
  for(let n=Math.max(1,Math.floor(s.n/128/room));n<=most;n++){const R=share(C,nx,[0,0,nx,ny],n);if(!R)return null;const out=[];
    for(const r of R){const P=A.map(a=>cut(a,nx,r)),m=P.reduce((m,a)=>a.reduce((p,q)=>Math.min(p,q),m),1e9),e=rangeOut();writeAll(e,P.map(a=>a.map(x=>x-m)),D&&D.map(a=>cut(a,nx,r)),r[2]);const d=e.end();if(d.length>room)break;
      const t=((f.min-T0)/10)*16+f.idx.length-1,k=pairNo(X+r[0],r[2],gx)*tri(gy)+pairNo(Y+r[1],r[3],gy),b=low+m;
      out.push(toText([f.v,Math.floor(t/65536)&255,t>>8&255,t&255,EVERY.indexOf(f.every||10)<<4|n,((X+3*Y+5*nx+7*ny)&7)<<5|(f.move?16:0)|(D?8:0)|f.g,f.lead,...(big?[k>>16]:[]),k>>8&255,k&255,b>>8&255,b&255,...(f.move?[clamp(Math.round(f.move[0]),0,255),Math.round(f.move[1]*256/360)&255]:[]),...d]))}
    if(out.length===n)return out}
  return null}
function decode(s){const d=fromText(s);if(!d)return null;
  if(d[0]===0){if(d.length<6)return null;const[key,name,unit]=new TextDecoder().decode(new Uint8Array(d.slice(5))).split('|');return name?{define:d[1],key,name,unit:unit||'',step:((d[2]<<8|d[3])<<16>>16)*10**(d[4]<<24>>24)}:null}
  const g=d[5]&7,every=EVERY[d[4]>>4],total=d[4]&15;if(d.length<11||!GRIDS[g]||!every||!total)return null;const[nx,ny]=GRIDS[g];let p=7;const k=(code3(g)?d[p++]<<16:0)|d[p]<<8|d[p+1];p+=2;
  if(k>=tri(nx)*tri(ny))return null;const[x,w]=pairOf(Math.floor(k/tri(ny)),nx),[y,h]=pairOf(k%tri(ny),ny),low=(d[p]<<8|d[p+1])<<16>>16;p+=2;const move=d[5]&16?[d[p++],d[p++]*360/256]:undefined;
  const t=d[1]*65536+(d[2]<<8|d[3]),n=t%16+1,[A,D]=readAll(rangeIn(d.slice(p)),n,w,h,d[5]&8);
  return{v:d[0],min:T0+Math.floor(t/16)*10,every,lead:d[6],total,tag:d[5]>>5,g,at:[x,y,w,h],move,idx:A.map(a=>a.map(q=>q+low)),dir:D||undefined}}
// numbers <-> steps
const toIdx=(V,x)=>V.steps?Math.max(0,V.steps.filter(s=>s<=x+1e-9).length-1):Math.floor(x/V.step+.5);
const toVal=(V,i)=>V.steps?V.steps[clamp(i,0,V.steps.length-1)]:i*V.step;
// keep every k-th cell each way, untouched
const thin=(a,nx,k)=>Array.from(a).filter((_,i)=>!(i%nx%k)&&!(Math.floor(i/nx)%k));
// --- live radar: RainViewer picture, 512 x 512, zoom 7, centred on 48.7, -123.6
const RADC='88ddee6cd1eb51c5e836bae51baee200a3e0009ad50091ca0088bf007fb40077aa0070a300699c006295005b8e005588005180004e78004a70004768ffee00ffe000ffd200ffc500ffb700ffaa00ff9f00ff9500ff8b00ff8100ff4400f23600e62800d91b00cd0d00c10000a800008f00007600005d0000ffaaffff9fffff95ffff8bffff81ffff77ffff6cffff62ffff58ffff4eff'.match(/.{6}/g).map(h=>[0,2,4].map(i=>parseInt(h.slice(i,i+2),16)));
const RADR=RADC.map((_,i)=>(10**((i+15)/10)/200)**(1/1.6)),merc=l=>Math.log(Math.tan(Math.PI/4+l*Math.PI/360));
function radarIdx(V,px){const o=new Int32Array(6912),k=512/(2.8125*Math.PI/180),memo={};
  const rate=(x,y)=>{const i=(y*512+x)*4;if(px[i+3]<255)return 0;const key=px[i]<<16|px[i+1]<<8|px[i+2];if(key in memo)return memo[key];let b=1e9,v=0;RADC.forEach((c,n)=>{const d=Math.abs(c[0]-px[i])+Math.abs(c[1]-px[i+1])+Math.abs(c[2]-px[i+2]);if(d<b){b=d;v=RADR[n]}});return memo[key]=v};
  // the picture's own pixel at the middle of each cell
  for(let j=0;j<72;j++)for(let i=0;i<96;i++)o[j*96+i]=toIdx(V,rate(Math.floor(256+(-125+(i+.5)*2.8/96+123.6)/2.8125*512),Math.floor(256-(merc(49.4-(j+.5)*1.4/72)-merc(48.7))*k)));
  return o}
function shift(A,B,min){const R=Math.min(24,Math.floor(90*min/60/2.15));let best=[-1,0,0];
  for(let dy=-R;dy<=R;dy++)for(let dx=-R;dx<=R;dx++){let n=0,a=0,b=0,aa=0,bb=0,ab=0;
    for(let y=Math.max(0,dy);y<72+Math.min(0,dy);y++)for(let x=Math.max(0,dx);x<96+Math.min(0,dx);x++){const q=B[y*96+x],p=A[(y-dy)*96+x-dx];n++;a+=p;b+=q;aa+=p*p;bb+=q*q;ab+=p*q}
    const v=(aa-a*a/n)*(bb-b*b/n),c=v>1e-9?(ab-a*b/n)/Math.sqrt(v):-1;if(c>best[0]+1e-12)best=[c,dx,dy]}
  return best[0]<.45?null:[best[1]*2.144*60/min,-best[2]*2.162*60/min]}
function motion(a,b,c,min){const v=[shift(a,b,min),shift(b,c,min),shift(a,c,2*min)];if(v.includes(null)||[0,1].some(i=>Math.hypot(v[2][0]-v[i][0],v[2][1]-v[i][1])>12))return null;
  const[e,n]=v[2];return[Math.hypot(e,n),(Math.atan2(e,n)*180/Math.PI+360)%360]}
