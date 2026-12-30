// place names, land mask, time wording and small helpers
const land=Uint8Array.from(atob('@@LAND@@'),c=>c.charCodeAt(0)),isLand=(x,y)=>land[y*W+x>>3]>>(7-(x&7))&1;
const PLACES=[['Victoria',48.43,-123.37,'VIC',1],['Sooke',48.37,-123.73,'SOOKE',1],['Port Renfrew',48.55,-124.42,'RENFREW',1],['Sidney',48.65,-123.40],['Duncan',48.78,-123.71],['Nanaimo',49.17,-123.94,'NANAIMO',1],['Tofino Inlet east',49.12,-124.95],['Vancouver',49.26,-123.11,'VAN',1],['Race Rocks',48.30,-123.53],['Port Angeles',48.12,-123.43,'P.ANGELES',1],['Friday Harbor',48.53,-123.01],['Bellingham',48.75,-122.48,'BHAM',1]].filter(p=>p[0]!=='Tofino Inlet east');
const px=p=>[(p[2]+125)/2.8*W,(49.4-p[1])/1.4*H];
const SEA=[18,30,54],LAND=[66,74,66],COAST=[244,232,196];
const base=new Uint8Array(W*H*3),edge=new Uint8Array(W*H);
for(let y=0;y<H;y++)for(let x=0;x<W;x++){const k=y*W+x,l=isLand(x,y);base.set(l?LAND:SEA,k*3);edge[k]=l&&((x&&!isLand(x-1,y))||(x<W-1&&!isLand(x+1,y))||(y&&!isLand(x,y-1))||(y<H-1&&!isLand(x,y+1)))?1:0}
const hm=m=>new Date(m*60000).toLocaleTimeString([],{hour:'numeric',minute:'2-digit'}).replace(':00','');
const day=m=>{const d=new Date(m*60000),t=new Date(),n=Math.abs(d-t)/864e5;return d.toDateString()===t.toDateString()?'':d.toLocaleDateString([],n<3?{weekday:'short'}:{month:'short',day:'numeric'})+' '};
async function copy(t,b){try{await navigator.clipboard.writeText(t);b.textContent='Copied'}catch(e){const r=document.createRange();r.selectNodeContents(b.parentNode.querySelector('code'));const s=getSelection();s.removeAllRanges();s.addRange(r);b.textContent='Selected, now copy it'}setTimeout(()=>b.textContent='Copy',1800)}
