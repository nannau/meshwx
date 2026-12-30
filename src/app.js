{
@@CODEC@@
const VARS=@@VARS@@,OUTLINE='@@COAST@@';
const $=i=>document.getElementById(i),W=192,H=144,KMX=1.072,KMY=1.081;
@@MAP@@
let all=[],defs={},pos=0,timer=null,shown=null,layer=1;
const now=()=>Math.floor(Date.now()/60000),clean=s=>s.toLowerCase().slice(0,12);
const FALLBACK=[[0,98,80,165],[.25,68,120,175],[.5,70,155,130],[.75,165,160,75],[1,175,90,65]];
// what we know about a variable; one we've never heard of still draws, just without a name
const info=v=>VARS[v]||defs[v]||{key:'map'+v,name:'Map '+v,unit:'steps',step:1,auto:true,note:'This app doesn’t know this map’s name or units yet.'};
// two forecasts can be on hand: ECMWF for the whole map (grid 6), HRDPS for close-ups. They are never mixed on one map.
let nwp='E';const modelOf=g=>g===6?'E':g>1?'H':'',NAMED={E:'ECMWF',H:'HRDPS'},both=v=>new Set(all.filter(f=>f.v===v).map(f=>f.m)).size>1;
const of=v=>{const a=all.filter(f=>f.v===v),b=a.filter(f=>f.m===nwp);return b.length?b:a},kinds=()=>[...new Set(all.map(f=>f.v))].sort((a,b)=>a-b),seen=f=>f.lead===SEEN;
function span(v){const V=info(v);if(V.range)return V.range;let a=1e9,b=-1e9;for(const f of of(v))for(const l of Object.values(f.L))for(let i=0;i<l.has.length;i++)if(l.has[i]){const x=toVal(V,l.idx[i]);a=Math.min(a,x);b=Math.max(b,x)}return a>b?[0,1]:a===b?[a-V.step,b+V.step]:[a,b]}
function paint(V,x,[lo,hi]){const C=V.colours||FALLBACK,q=V.auto?(x-lo)/(hi-lo||1):x;if(q<=C[0][0])return C[0].slice(1);
  for(let i=1;i<C.length;i++)if(q<=C[i][0]){const a=C[i-1],b=C[i],t=(q-a[0])/(b[0]-a[0]);return[1,2,3].map(n=>a[n]+(b[n]-a[n])*t)}return C[C.length-1].slice(1)}
// The cell drawn at a map pixel: its own value, never a blend. Close-ups (finer grids) lie on top of wider maps.
const layers=f=>Object.keys(f.L).map(Number).sort((a,b)=>a-b);
// number of the grid cell at a spot on the map (x 0-192, y 0-144), straight from the model's own projection
function cellNo(g,x,y){const[nx,ny]=GRIDS[g],k=APART[g];let i,j;if(g<2){i=Math.floor(x/2/k);j=Math.floor(y/2/k)}else if(g===6){i=Math.round(x*2.8/192/.25);j=Math.round((y*1.4/144-.15)/.25)}else{const[p,q]=toCell(49.4-y*1.4/144,-125+x*2.8/192);i=Math.round(p/k);j=Math.round(q/k)}return clamp(j,0,ny-1)*nx+clamp(i,0,nx-1)}
function cellAt(f,x,y){if(x<0||y<0||x>=W||y>=H)return null;for(const g of layers(f)){const k=cellNo(g,x,y);if(f.L[g].has[k])return[f.L[g],k]}return null}
// value at a spot, NaN where unknown. Radar can be slid along its motion by dt minutes.
function value(f,x,y,dt=0){if(dt&&f.move){const d=f.move[0]*dt/60,a=f.move[1]*Math.PI/180;x-=d*Math.sin(a)/KMX;y+=d*Math.cos(a)/KMY}
  const c=cellAt(f,x,y);return c?toVal(info(f.v),c[0].idx[c[1]]):NaN}
// the screen is always 192 x 144 dots. For the part of the map showing: each dot's cell, and land, sea and coast drawn at that size
let seenAs='',view={};
function viewed(){const key=Z.join();if(key===seenAs)return view;seenAs=key;view={T:{},base,edge};if(Z[2]>1){const c=document.createElement('canvas');c.width=W;c.height=H;const x=c.getContext('2d',{willReadFrequently:true});
    x.setTransform(Z[2]/10,0,0,Z[2]/10,-Z[0]*Z[2],-Z[1]*Z[2]);x.fill(new Path2D(OUTLINE),'evenodd');const d=x.getImageData(0,0,W,H).data,l=(i,j)=>d[(j*W+i)*4+3]>127;view.base=new Uint8Array(W*H*3);view.edge=new Uint8Array(W*H);
    for(let j=0;j<H;j++)for(let i=0;i<W;i++){const k=j*W+i,m=l(i,j);view.base.set(m?LAND:SEA,k*3);view.edge[k]=m&&((i&&!l(i-1,j))||(i<W-1&&!l(i+1,j))||(j&&!l(i,j-1))||(j<H-1&&!l(i,j+1)))?1:0}}return view}
function dots(g){const v=viewed();if(!v.T[g]){const o=v.T[g]=new Int32Array(W*H);for(let j=0;j<H;j++)for(let i=0;i<W;i++)o[j*W+i]=cellNo(g,Z[0]+(i+.5)/Z[2],Z[1]+(j+.5)/Z[2])}return v.T[g]}
// what part of the map is showing: left, top and how many times larger. Close-ups get zoomed to.
let Z=[0,0,1],marks=[];
function closeUp(f){const l=f&&f.L[2]||f&&f.L[0]&&f.L[0].has.includes(0)&&f.L[0],g=f&&f.L[2]?2:0;if(!l)return null;let a=W,b=H,c=0,d=0;
  for(let y=0;y<H;y++)for(let x=0;x<W;x++)if(l.has[cellNo(g,x+.5,y+.5)]){a=Math.min(a,x);c=Math.max(c,x+1);b=Math.min(b,y);d=Math.max(d,y+1)}
  if(!c)return null;const k=clamp(Math.floor(Math.min(W/(c-a),H/(d-b))*.8*2)/2,1,6);return k<1.5?null:[clamp((a+c-W/k)/2,0,W-W/k),clamp((b+d-H/k)/2,0,H-H/k),k]}
const put=(e,x,y)=>{e.style.left=(x-Z[0])*Z[2]/W*100+'%';e.style.top=(y-Z[1])*Z[2]/H*100+'%'};
// codes that were sent together
const S0=()=>{const q=steps()[pos];return q&&q[0]};
const sets=f=>{const o={};for(const p of f.got)(o[p.set]=o[p.set]||[]).push(p);return Object.values(o)},full=f=>sets(f).every(a=>a.length>=a[0].total);
function steps(){const a=of(layer),l=a[a.length-1];return a.map(f=>[f,0]).concat(l&&l.move&&l.move[0]?[10,20,30,40,50,60].map(d=>[l,d]):[])}
// how far a map is from now, in plain words
const away=d=>{const a=Math.abs(d),t=a<90?`${Math.round(a/5)*5||5} min`:a<2880?`${Math.round(a/60)} h`:`${Math.round(a/1440)} days`;return d<0?t+' ago':'in '+t};
const gapOf=v=>{const V=info(v),a=of(v);return V.every||(a.length&&seen(a[a.length-1])?10:180)};
const slotNow=v=>{const g=gapOf(v),n=now(),a=of(v);return a.length&&seen(a[a.length-1])?Math.floor(n/g)*g:(Math.round(n/g))*g};
const isOld=f=>seen(f)?now()-f.min>30:now()-f.min>90;
const isNow=f=>!isOld(f)&&(seen(f)?now()-f.min<=30:f.min===slotNow(f.v)||Math.abs(f.min-now())<=45);
const stale=v=>of(v).every(isOld);
function nowPos(){const a=of(layer),n=now();if(a.length&&seen(a[a.length-1]))return a.length-1;const c=slotNow(layer);let b=0;a.forEach((f,i)=>{if(Math.abs(f.min-c)<Math.abs(a[b].min-c))b=i});return b}
// one block per time: maps we have, and the ones still missing
function slots(){const S=steps(),a=of(layer);if(!a.length)return[];const g=gapOf(layer),c=slotNow(layer),l=a[a.length-1],T=new Map(),radar=seen(l);
  let from,to;if(radar?now()-l.min>60:c-l.min>720){from=l.min-11*g;to=l.min;from=Math.max(from,a[0].min)}
  else{from=Math.max(Math.min(a[0].min,c),c-12*(radar?g/2:g/3));to=radar?c:Math.max(l.min,c+1440)}
  for(let t=Math.ceil(from/g)*g;t<=to;t+=g)T.set(t,null);
  S.forEach(([f,d],i)=>{const t=f.min+d;if(t<from&&!(radar&&from-t<=180))return;const k=Math.round(t/g)*g;if(T.get(k)===null)T.delete(k);T.set(d?t+.1:t,{i,f,d})});
  return[...T].sort((a,b)=>a[0]-b[0]).map(([t,s])=>({t:Math.floor(t),...s}))}
const short=m=>{const d=new Date(m*60000),h=d.getHours(),q=d.getMinutes();return`${h%12||12}${q?':'+String(q).padStart(2,'0'):''}${h<12?'a':'p'}`};
let popped=new Set();
function strip(){const L=slots(),n=now(),c=slotNow(layer),V=info(layer),a=of(layer),radar=a.length&&seen(a[a.length-1]),recent=radar&&n-a[a.length-1].min<=60;
  $('blocks').replaceChildren(...L.map(s=>{const b=document.createElement('button'),i=document.createElement('i'),l=document.createElement('span'),f=s.f;
    if(f)for(const{g,at:[x,y,w,h]}of f.got){const[nx,ny]=GRIDS[g],u=document.createElement('u');u.style.cssText=`left:${x/nx*100}%;top:${y/ny*100}%;width:${w/nx*100}%;height:${h/ny*100}%`;i.append(u)}
    const past=f&&!s.d&&isOld(f),cur=!s.d&&s.t===c,ago=Math.round((n-s.t)/10)*10;b.className=[s.d?'guess':'',past?'past':'',cur?'now':'',f&&popped.has(f)&&!s.d?'new':''].join(' ').trim();
    l.textContent=recent?(s.d?'+'+s.d:ago>0?'-'+ago:'now'):cur?'now':short(s.t);b.append(i,l);if(f)b.setAttribute('aria-pressed',s.i===pos);
    b.setAttribute('aria-label',`${day(s.t)}${hm(s.t)}, ${!f?'no map':s.d?'guess':!full(f)?'some pieces missing':past?'old map':'map ready'}`);
    b.onclick=()=>{stop();if(f){pos=s.i;draw();$('blocks').querySelector('[aria-pressed=true]')?.focus()}else $('msg').textContent=radar?'No radar for that time.':`Not loaded. Ask the bot: map ${V.key}`};return b}));popped.clear();}
const small=document.createElement('canvas');small.width=W;small.height=H;
// Arrows are drawn in dots half the size of the map's, so all 16 directions keep a clean head and a straight shaft.
const arrows={};
function sprite(to,len){const id=to+','+len;if(arrows[id])return arrows[id];const a=to*Math.PI/8,s=Math.sin(a),c=Math.cos(a),P=[],R=Math.ceil(len/2)+2,head=9;
  for(let y=-R;y<R;y++)for(let x=-R;x<R;x++){const p=x+.5,q=y+.5,u=p*s-q*c+len/2,v=Math.abs(p*c+q*s);if((u>=0&&u<=len-head+1&&v<=1.3)||(u>=len-head&&u<=len&&v<=(len-u)*.62+.15))P.push([x,y])}return arrows[id]=P}
// x, y: dots on the 192 x 144 screen; from: 16ths, where the wind comes from
function arrow(c,x,y,from,k,room){const P=k<2?[-2,-1,0,1].flatMap(a=>[-2,-1,0,1].map(b=>[a,b])):sprite((from+8)%16,Math.min(room*2,Math.round((16+Math.min(k,40)*.3)/2)*2));
  c.fillStyle='#0a1020';for(const[a,b]of P)c.fillRect(x*2+a-1,y*2+b-1,3,3);c.fillStyle='#fff';for(const[a,b]of P)c.fillRect(x*2+a,y*2+b,1,1)}
// one arrow in the middle of each cell, or of every 2nd, 3rd... cell when they are small; moved aside for place names
function windArrows(c,f){const V=info(f.v),el=$('cv'),u=W/(el.clientWidth||W),box=(e,w=e.offsetWidth)=>[e.offsetLeft*u,e.offsetTop*u,(e.offsetLeft+w)*u,(e.offsetTop+e.offsetHeight)*u],km=$('km'),names=[...marks.filter(m=>!m[1].hidden).map(m=>box(m[1])),box(km,km.offsetWidth+6+km.firstElementChild.offsetWidth)];
  for(const g of layers(f)){const l=f.L[g];if(!l.dir)continue;const[nx,ny]=GRIDS[g],size=(g===6?17.1:g<2?2*APART[g]:2.33*APART[g])*Z[2],step=Math.max(1,Math.ceil(14/size)),room=Math.min(14,Math.floor(size*step)-3),tall=g===6?25.7*Z[2]:size*step;
    for(let j=step>>1;j<ny;j+=step)for(let i=step>>1;i<nx;i+=step){const k=j*nx+i;if(!l.has[k])continue;let la,lo;if(g===6){la=49.25-j/4;lo=-125+i/4}else if(g<2){la=49.4-(j+.5)*APART[g]*1.4/72;lo=-125+(i+.5)*APART[g]*2.8/96}else[la,lo]=fromCell(i*APART[g],j*APART[g]);
      const x=Math.round(((lo+125)/2.8*W-Z[0])*Z[2]),y0=Math.round(((49.4-la)/1.4*H-Z[1])*Z[2]),h=Math.min(room,11)/2+1,m=tall/2-4;
      const y=[0,-5,5,-8,8].filter(d=>!d||Math.abs(d)<=m).map(d=>y0+d).find(y=>x>=h-3&&x<=W-h+2&&y>=h-3&&y<=H-h+2&&!names.some(([a,b,p,q])=>x+h>a&&x-h<p&&y+h>b&&y-h<q));
      if(y!==undefined)arrow(c,x,y,l.dir[k],toVal(V,l.idx[k]),room)}}}
function tabs(){const K=kinds();if(K.length&&!K.includes(layer))layer=K[0];
  $('tabs').replaceChildren(...K.map(v=>{const b=document.createElement('button');b.textContent=info(v).short||info(v).name;b.dataset.v=v;b.setAttribute('aria-label',info(v).name+(stale(v)?', old':''));if(stale(v))b.className='stale';b.setAttribute('aria-pressed',v===layer);b.onclick=()=>{stop();layer=v;pos=nowPos();Z=Z[2]>1||(S0()&&S0().m==='H')?closeUp(S0())||[0,0,1]:[0,0,1];draw();$('tabs').querySelector(`[data-v="${v}"]`).focus();try{localStorage.setItem('wx4map',v)}catch(e){}};return b}))}
function key(V,r){const S=V.steps&&V.steps.filter(s=>s>=(V.from||0)),n=S?S.length-1:1,at=x=>S?Math.max(0,toIdx(V,x)-toIdx(V,S[0]))/n:(x-r[0])/(r[1]-r[0]);
  const val=t=>S?S[Math.round(t*n)]:r[0]+(r[1]-r[0])*t;const dry=S?.12:0,put=p=>dry+(1-dry)*p,rgb=c=>`rgb(${c.map(Math.round)})`;
  $('bar').style.background=(dry?`linear-gradient(90deg,${rgb(SEA)} 50%,${rgb(LAND)} 50%) bottom/100% 12% no-repeat,`:'')+`linear-gradient(0deg,${Array.from({length:41},(_,i)=>`${rgb(paint(V,val(i/40),r))} ${put(i/40)*100}%`)})`;
  const T=V.ticks||[[r[0],r[0]],[(r[0]+r[1])/2,(r[0]+r[1])/2],[r[1],r[1]]].map(([x,t])=>[x,String(+t.toFixed(2)).length>4?String(Math.round(t)):String(+t.toFixed(2))]);const unit=V.scale_unit||(V.ticks?'':V.unit);$('ticks').replaceChildren(...(dry?[[null,'dry'],...T]:T).map(([x,t])=>{const e=document.createElement('span'),p=x===null?0:put(at(x));e.textContent=t;e.style.bottom=p*100+'%';e.className=p<.05?'a':p>.95?'z':'';if(p>.95&&unit){const u=document.createElement('small');u.textContent=unit;e.append(u)}return e}))}
function draw(){tabs();const S=steps(),c0=small.getContext('2d'),im=c0.createImageData(W,H),D=im.data;pos=clamp(pos,0,Math.max(0,S.length-1));const s=S[pos],f=s&&s[0],V=info(layer),r=span(layer);
  const G=f?layers(f):[],vw=viewed(),TT=s&&s[1]?null:G.map(g=>[f.L[g],dots(g)]),memo=new Map();let gap=false;const has=new Uint8Array(W*H);
  for(let y=0;y<H;y++)for(let x=0;x<W;x++){const k=y*W+x,o=k*4;let v=NaN,q=[vw.base[k*3],vw.base[k*3+1],vw.base[k*3+2]];
    if(TT){for(const[l,t]of TT)if(l.has[t[k]]){v=toVal(V,l.idx[t[k]]);break}}else if(f)v=value(f,Z[0]+(x+.5)/Z[2],Z[1]+(y+.5)/Z[2],s[1]);
    if(v===v){has[k]=1;if(!(v<(V.from??-1e9))){let c=memo.get(v);if(!c)memo.set(v,c=paint(V,v,r));q=c}}else if(f){gap=true;q=q.map(n=>n*.5)}
    if(vw.edge[k])q=v===v||!f?COAST:COAST.map(n=>n*.45);D[o]=q[0];D[o+1]=q[1];D[o+2]=q[2];D[o+3]=255}
  // a dotted frame around what was sent
  if(gap)for(let y=0;y<H;y++)for(let x=0;x<W;x++)if(!has[y*W+x]&&(x+y)%4<2&&((x&&has[y*W+x-1])||(x<W-1&&has[y*W+x+1])||(y&&has[y*W+x-W])||(y<H-1&&has[y*W+x+W])))D.set([244,232,196],(y*W+x)*4);
  c0.putImageData(im,0,0);const c=$('cv').getContext('2d');c.imageSmoothingEnabled=false;c.drawImage(small,0,0,W*2,H*2);frameZoom(f);
  if(f)windArrows(c,f);
  key(V,r);$('nodata').classList.toggle('on',!!f&&gap&&!s[1]);$('gap').textContent=f&&!full(f)?'Dark: ask for a place there to fill it in':'Dark: not sent';$('side').hidden=!f&&!all.length;$('hello').hidden=!!f;$('play').disabled=S.length<2;$('play').hidden=!f;for(const q of['.key','.when','.strip'])document.querySelector(q).hidden=!f;
  const t=f?f.min+s[1]:0,old=f&&!s[1]&&isOld(f),cur=f&&!s[1]&&isNow(f),l=of(layer).pop(),dead=f&&stale(layer),A=f?s[1]?`guess, ${away(t-now())}`:cur?(seen(f)&&now()-f.min>=5?away(f.min-now()):'now'):away(f.min-now()):'';
  $('clock').textContent=f?hm(t):'';$('date').textContent=f?new Date(t*60000).toLocaleDateString('en-US',{weekday:'short',month:'short',day:'numeric'}).replace(',',''):'';
  $('rel').textContent=A;$('rel').className=old?'isold':cur?'isnow':'';$('chip').textContent=old?`old, ${A}`:'';$('chip').className='isold';
  const run=f?f.min-f.lead*60:0,ra=now()-run;
  $('src').textContent=!f||s[1]||seen(f)?'':`${NAMED[f.m]?NAMED[f.m]+' forecast, ':''}${ra>1080&&!old?'newer one due':`made ${away(run-now())}`}`;
  for(const e of['map','bar'])$(e).classList.toggle('stale',!!old);$('oldbar').hidden=!old;
  $('oldbar').textContent=!old?'':dead?'Old map. Paste a new code.':'This time has passed.';
  strip();status();if(!timer)codesFor(f)}
// --- plain words
const DIR=['north','north','northeast','east','east','east','southeast','south','south','south','southwest','west','west','west','northwest','north'];
const wet=x=>x<.1?'dry':x<2.5?'light rain':x<7.5?'moderate rain':'heavy rain';
const show=(V,x)=>`${+x.toFixed(V.step<1?String(V.step).split('.')[1]?.length||0:0)}${V.unit==='%'||V.unit[0]==='°'?'':' '}${V.unit}`.replace(/(\d)°/,'$1 °');
function readAt(x,y){const q=steps()[pos];if(!q)return null;const[f,d]=q,V=info(f.v),z=value(f,x,y,d);if(z!==z)return['no data'];
  const c=cellAt(f,x,y);if(c&&c[0].dir){const k=Math.round(z*1.852);return k<4?['calm']:[`${k} km/h`,`from ${DIR[c[0].dir[c[1]]]}`]}return[V.key==='rain'||V.key==='radar'?wet(z):show(V,Math.round(z/V.step)*V.step)]}
function status(){const K=kinds(),A=$('age'),o=K.filter(stale);A.className=o.length?'old':'';
  A.textContent=K.length&&o.length===K.length?'All your maps are old':'';
  popup()}
// --- the spot being read, in map pixels
let spot=null;
function popup(){const r=spot&&readAt(spot[0],spot[1]);me.hidden=pop.hidden=!r;$('hint').hidden=!!spot||!all.length;if(!r)return;const[x,y]=spot;
  for(const e of[me,pop])put(e,x,y);const X=(x-Z[0])*Z[2],Y=(y-Z[1])*Z[2];if(X<0||Y<0||X>W||Y>H)me.hidden=pop.hidden=true;
  pop.style.transform=`translate(${X>W*.55?'calc(-100% - 11px)':'11px'},${Y<H*.3?'-6px':'calc(-100% + 6px)'})`;
  pop.replaceChildren(...r.map((t,i)=>{const e=document.createElement(i?'small':'b');e.textContent=t;return e}))}
function goTo(x,y){spot=x===null?null:[clamp(x,1,W-1),clamp(y,1,H-1)];popup();try{localStorage.setItem('wx4spot',JSON.stringify(spot))}catch(e){}}
// Codes to pass on. Maps that came as codes are passed on as the very same codes; downloaded ones are packed here.
function shareCodes(f){if(f.codes.length)return[f.codes,f.span];
  const l=f.L[seen(f)?0:6],a=of(f.v).filter(q=>!q.codes.length&&q.lead!==undefined&&(seen(f)?q.min<=f.min:q.min>=f.min)),S=(seen(f)?a.slice(-7):a.slice(0,9));if(!l)return null;
  const pack=(L,g)=>{const k=seen(f)?APART[g]:1,nx=GRIDS[seen(f)?0:6][0],o=(q,n)=>{const z=q.L[seen(f)?0:6];return z[n]&&thin(z[n],nx,k)};return encode({v:f.v,min:L[0].min,every:f.every,lead:L[0].lead,g,move:L[L.length-1].move,idx:L.map(q=>o(q,'idx')),dir:l.dir&&L.map(q=>o(q,'dir'))},seen(f)?6:8)};
  for(const g of seen(f)?[0,1]:[6]){const m=pack(S,g);if(m)return[m,[S[0].min,S[S.length-1].min,S.length]];if(seen(f)){const o=pack([f],g);if(o)return[o,[f.min,f.min,1]]}}
  for(let n=S.length-1;n>0;n--){const m=pack(S.slice(0,n),6);if(m)return[m,[f.min,S[n-1].min,n]]}return null}
function codesFor(f){const k=f?[f.v,f.min,f.lead,f.got.length,of(f.v).length].join():'';if(k===shown)return;shown=k;const out=$('out'),[m,L]=f&&shareCodes(f)||[];
  if(!m){$('share').hidden=true;out.replaceChildren();return}
  $('share').hidden=false;
  $('count').textContent=m.length>1?`these ${m.length} messages`:'this message';$('what').textContent=L[2]>1?`${info(f.v).name}, ${L[2]} times: ${day(L[0])}${hm(L[0])} to ${day(L[1])}${hm(L[1])}.`:`${info(f.v).name}, ${day(f.min)}${hm(f.min)}.`;
  out.replaceChildren(...m.map((s,i)=>{const l=document.createElement('li'),p=document.createElement('p'),c=document.createElement('code'),b=document.createElement('button');p.textContent=m.length>1?`Piece ${i+1} of ${m.length}`:'One message';c.textContent=s;b.textContent='Copy';b.onclick=()=>copy(s,b);l.append(p,c,b);return l}))}
// --- keeping maps
const sort=()=>{all.sort((a,b)=>a.min-b.min);all=kinds().flatMap(v=>['','E','H'].flatMap(m=>all.filter(f=>f.v===v&&f.m===m).slice(-24)))};
function save(){try{localStorage.setItem('wx4b',JSON.stringify({defs,all:all}))}catch(e){}}
function load(){try{const j=JSON.parse(localStorage.getItem('wx4b')||'{}');defs=j.defs||{};all=(j.all||[]).filter(f=>!f.demo)}catch(e){all=[]}}
function add(text,quiet){const found=[...new Set(text.match(/WX\d\.[A-Za-z0-9_-]+/g)||[])],touched=new Set(),groups=new Map();let bad=0,old=0,learned='',newer=null,first=null;
  for(const s of found){if(!s.startsWith('WX4.')){old++;continue}const p=decode(s);if(!p){bad++;continue}
    if(p.define){if(!VARS[p.define]&&p.step>0){defs[p.define]={key:clean(p.key),name:p.name.slice(0,20),unit:p.unit.slice(0,8),step:p.step,auto:true};learned=p.name.slice(0,20)}continue}
    if(!touched.size&&!quiet)all=all.filter(q=>!q.demo);
    const[nx,ny]=GRIDS[p.g],[x0,y0,w,h]=p.at,set=[p.g,p.tag,p.total,p.min,p.idx.length].join('.'),id=[p.v,p.lead,set].join(),key=p.at.join(),last=p.min+(p.idx.length-1)*p.every;m=modelOf(p.g);let again=false;
    p.idx.forEach((a,n)=>{const min=p.min+n*p.every,lead=p.lead===SEEN?SEEN:Math.min(254,p.lead+Math.floor(n*p.every/60));let f=all.find(q=>q.v===p.v&&q.min===min&&q.m===m);
      if(f&&(f.demo!==!!quiet||f.lead>lead)){all=all.filter(q=>q!==f);f=null}
      if(f&&f.lead<lead){newer=f;return}
      if(!f){f={v:p.v,m,min,lead,every:p.every,demo:!!quiet,got:[],codes:[],span:[p.min,last,p.idx.length],L:{}};all.push(f)}
      if(n===p.idx.length-1&&p.move)f.move=p.move;const l=f.L[p.g]=f.L[p.g]||{has:Array(nx*ny).fill(0),idx:Array(nx*ny).fill(0)};if(p.dir&&!l.dir)l.dir=Array(nx*ny).fill(0);
      a.forEach((q,i)=>{const k=(y0+Math.floor(i/w))*nx+x0+i%w;l.idx[k]=q;l.has[k]=1;if(p.dir)l.dir[k]=p.dir[n][i]});
      if(f.got.some(q=>q.set===set&&q.at.join()===key))again=true;else{f.got.push({set,g:p.g,total:p.total,at:p.at});f.codes.push(s)}
      f.span=[Math.min(f.span[0],p.min),Math.max(f.span[1],last),Math.max(f.span[2],p.idx.length)];
      touched.add(f);const G=groups.get(id)||{maps:new Set(),again,set,total:p.total,g:p.g,at:p.at};G.maps.add(f);groups.set(id,G);first=first||f})}
  if(!quiet)popped=new Set(touched);sort();if(touched.size||learned){stop();if(first&&!quiet)nwp=first.m||nwp;if(first&&!quiet&&![...touched].some(q=>q.v===layer))layer=first.v;tabs();pos=nowPos();
    if(!quiet&&touched.size){const S=steps(),mine=i=>S[i]&&touched.has(S[i][0])&&!S[i][1];if(!mine(pos)){const i=S.findIndex((_,i)=>mine(i));if(i>=0)pos=i}}const q=[...groups.values()][0],m=S0();if(!quiet&&q)Z=q.g===2||(q.g===0&&closeUp(m)&&m.got.every(p=>p.g===0))?closeUp(m)||[0,0,1]:[0,0,1];save();draw()}
  if(quiet)return;const at=m=>day(m)+hm(m),say=[...groups.values()].map(({maps,again,set,total,g})=>{const L=[...maps].sort((a,b)=>a.min-b.min),f=L[0],l=L[L.length-1],N=info(f.v).name,T=L.length>1?`${at(f.min)} to ${at(l.min)}`:at(f.min),O=isOld(l)?' (old)':'';
      const n=f.got.filter(q=>q.set===set).length;return n>=total?again&&total===1?`Already had ${N.toLowerCase()}, ${T}${O}.`:`${N} is complete: ${T}${O}.`:`${N}, ${T}${O}: ${n} of ${total} pieces.`});
  $('msg').textContent=[!found.length?'That’s not a map code. They start with WX4.':'',old&&'That code is from an older version of this app.',learned&&`Learned a new map type: ${learned}.`,...(say.length>4?[`Loaded ${touched.size} maps.`]:say),newer?`Kept the newer forecast you already have for ${hm(newer.min)}.`:'',bad?`${bad} code${bad>1?'s were':' was'} damaged. Copy the whole message.`:''].filter(Boolean).join(' ');
  if(touched.size&&!bad)$('code').value='';if(touched.size)$('code').blur()}
function frameZoom(f){const c=closeUp(f),b=$('zoom');b.hidden=!c&&Z[2]===1&&!both(layer);b.textContent=Z[2]>1||(f&&f.m==='H'&&both(layer))?'Whole map':both(layer)?'Close-up':'Zoom in';
  for(const[d,l,x,y,left,extra]of marks){put(d,x,y);const a=(x-Z[0])*Z[2]/W*100,b=(y-Z[1])*Z[2]/H*100;d.hidden=l.hidden=a<0||a>100||b<0||b>100||(extra&&Z[2]<2);
    if(left){l.style.left='auto';l.style.right=`calc(${100-a}% + 9px)`}else l.style.left=`calc(${a}% + 9px)`;l.style.top=`calc(${b}% - 9px)`}
  const n=Z[2]>2?10:Z[2]>1?20:50;$('km').style.width=n/KMX/W*Z[2]*100+'%';$('km').firstElementChild.textContent=n+' km'}
function stop(){clearInterval(timer);timer=null;$('play').className='';$('play').setAttribute('aria-label','Play')}
// --- live weather, when online
const getJson=async u=>{const q=await fetch(u);if(!q.ok)throw Error(q.status);return q.json()},whole=({g,idx,dir,...f})=>({...f,m:modelOf(g),got:[],codes:[],L:{[g]:{has:Array(idx.length).fill(1),idx,...(dir?{dir}:{})}}});
const iso=h=>new Date((Math.floor(now()/180)*180+h*60)*60000).toISOString().slice(0,16);
// raw hourly values of exactly these model cells; nan and nearest switch off the service's elevation correction and land preference
const CELLS=Array.from({length:72},(_,k)=>[49.25-Math.floor(k/12)/4,-125+k%12/4]);
function forecastUrl(C){const P=C,names=Object.values(VARS).flatMap(v=>[v.source,v.direction]).filter(Boolean);
  return`https://api.open-meteo.com/v1/forecast?latitude=${P.map(p=>p[0].toFixed(3))}&longitude=${P.map(p=>p[1].toFixed(3))}&elevation=${C.map(()=>'nan')}&cell_selection=nearest&hourly=${names}&models=ecmwf_ifs025&wind_speed_unit=kn&start_hour=${iso(0)}&end_hour=${iso(27)}&timeformat=unixtime&timezone=UTC`}
async function getForecast(){const m=await getJson('https://api.open-meteo.com/data/ecmwf_ifs025/static/meta.json'),P=await getJson(forecastUrl(CELLS)),run=m.last_run_initialisation_time,out=[];
  if(P.length!==72||P.some((p,k)=>Math.abs(p.latitude-CELLS[k][0])>.005||Math.abs(p.longitude-CELLS[k][1])>.005||Object.values(p.hourly).some(a=>a.length!==p.hourly.time.length)))throw Error('forecast');
  P[0].hourly.time.forEach((t,k)=>{if(t%10800)return;for(const[v,V]of Object.entries(VARS))if(V.source){const g=n=>P.map(p=>p.hourly[n][k]),a=g(V.source),d=V.direction&&g(V.direction);if(!a.every(Number.isFinite)||(d&&!d.every(Number.isFinite)))continue;
    out.push(whole({v:+v,min:t/60,every:180,lead:clamp(Math.floor((t-run)/3600),0,254),g:6,idx:a.map(x=>toIdx(V,x)),dir:d&&d.map(x=>Math.floor(x/22.5+.5)%16)}))}});return out}
async function getRadar(){const j=await getJson('https://api.rainviewer.com/public/weather-maps.json'),P=j.radar.past.slice(-7);if(P.length<7)throw Error('radar');
  const C=await Promise.all(P.map(async p=>{const q=await fetch(`${j.host}${p.path}/512/7/48.7/-123.6/2/0_0.png`);if(!q.ok)throw Error(q.status);const b=await createImageBitmap(await q.blob(),{colorSpaceConversion:'none',premultiplyAlpha:'none'}),c=document.createElement('canvas');c.width=c.height=512;const x=c.getContext('2d');x.drawImage(b,0,0);return radarIdx(VARS[2],x.getImageData(0,0,512,512).data)}));
  const mv=motion(C[0],C[3],C[6],(P[6].time-P[3].time)/60)||undefined;return C.map((c,i)=>whole({v:2,min:P[i].time/60,every:10,lead:SEEN,g:0,idx:Array.from(c),move:mv}))}
let busy=false;
async function latest(){if(busy)return;busy=true;const M=$('msg'),B=$('live');B.disabled=true;B.textContent='Getting weather…';
  const[a,b]=await Promise.allSettled([getForecast(),getRadar()]),ok=q=>q.status==='fulfilled'&&q.value.length,A=ok(a),R=ok(b);
  if(A||R){stop();all=all.filter(f=>!f.demo&&!(A&&VARS[f.v]?.source)&&!(R&&f.v===2)).concat(A?a.value:[],R?b.value:[]);sort();save();tabs();pos=nowPos();draw()}
  M.textContent=A&&R?'Latest weather loaded.':A?'Got the forecasts, but not the radar.':R?'Got the radar, but not the forecasts.':'No internet, so no new weather.';B.disabled=false;B.textContent='Get latest weather';busy=false}
// --- start
const SNAP='@@SNAP@@',snap=()=>{stop();all=[];Z=[0,0,1];nwp='E';add(SNAP,true)};
try{const v=JSON.parse(localStorage.getItem('wx4spot'));if(v&&v.length===2&&v.every(Number.isFinite))spot=v}catch(e){}
const me=document.createElement('i');me.className='dot me';
for(const p of PLACES){const[x,y]=px(p),d=document.createElement('i'),l=document.createElement('span');d.className='dot';l.className='pl';l.textContent=p[3]||p[0].toUpperCase();marks.push([d,l,x,y,p[3]==='BHAM'||p[3]==='SOOKE'||p[0]==='Race Rocks',!p[4]]);$('map').append(d,l)}
const pop=document.createElement('div');pop.id='pop';pop.setAttribute('role','status');$('map').append(me,pop);
// the button swaps between the whole map and the close-up, keeping the time if both have it
$('zoom').onclick=()=>{stop();const q=S0(),t=q&&q.min,out=Z[2]>1||(q&&q.m==='H');if(both(layer)){nwp=out?'E':'H';const S=steps(),i=S.findIndex(a=>a[0].min===t&&!a[1]);pos=i<0?nowPos():i;Z=out?[0,0,1]:closeUp(S0())||[0,0,1]}else Z=Z[2]>1?[0,0,1]:closeUp(q)||Z;draw()};
$('map').onclick=e=>{if(!all.length||e.target.closest('button'))return;const r=$('cv').getBoundingClientRect(),x=Z[0]+(e.clientX-r.left)/r.width*W/Z[2],y=Z[1]+(e.clientY-r.top)/r.height*H/Z[2];
  spot&&Math.hypot(x-spot[0],y-spot[1])<6/Z[2]?goTo(null):goTo(x,y)};
$('map').onkeydown=e=>{const d={ArrowLeft:[-3,0],ArrowRight:[3,0],ArrowUp:[0,-3],ArrowDown:[0,3]}[e.key];if(e.key==='Escape')goTo(null);if(d&&all.length){e.preventDefault();const[x,y]=spot||[W/2,H/2];goTo(x+d[0],y+d[1])}};
$('play').onclick=()=>{if(timer){stop();return draw()}$('play').className='on';$('play').setAttribute('aria-label','Stop');timer=setInterval(()=>{pos=(pos+1)%steps().length;draw()},600)};
$('form').onsubmit=async e=>{e.preventDefault();let t=$('code').value;if(!t.trim())try{t=await navigator.clipboard.readText()}catch(e){$('code').focus();$('msg').textContent='Hold in the box, then tap Paste.';return}add(t)};
$('code').addEventListener('paste',()=>setTimeout(()=>add($('code').value)));
$('clear').onclick=()=>{stop();all=[];Z=[0,0,1];pos=0;save();draw();$('msg').textContent='';$('more').open=false;scrollTo(0,0)};
$('saved').onclick=()=>{snap();$('msg').textContent='Example from December 28, 2026.';$('more').open=false;scrollTo(0,0)};
$('try').onclick=()=>$('saved').click();
$('live').onclick=latest;
try{layer=+localStorage.getItem('wx4map')||1}catch(e){}
load();sort();const fresh=all.some(f=>f.v===2&&now()-f.min<20);tabs();pos=nowPos();draw();setInterval(()=>{if(!timer)draw()},60000);
if(window===top){$('live').hidden=false;if(navigator.onLine&&!fresh)latest()}
if(window===top&&'serviceWorker'in navigator&&location.protocol.startsWith('http')){const w=navigator.serviceWorker,had=w.controller;w.register('sw.js',{updateViaCache:'none'}).then(r=>r.update()).catch(()=>{});
  // a new version has arrived: show it, unless something is being typed (saved maps are kept)
  let once=false;w.addEventListener('controllerchange',()=>{if(had&&!once&&!$('code').value){once=true;location.reload()}})}
}
