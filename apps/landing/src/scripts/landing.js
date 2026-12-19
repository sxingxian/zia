{
const R=document.documentElement;
try{const t=localStorage.getItem('zia-theme');if(t)R.dataset.theme=t}catch(e){}
const isDark=()=>R.dataset.theme?R.dataset.theme==='dark':matchMedia('(prefers-color-scheme: dark)').matches;
document.getElementById('theme').addEventListener('click',()=>{R.dataset.theme=isDark()?'light':'dark';try{localStorage.setItem('zia-theme',R.dataset.theme)}catch(e){};last=-1;frame()});
const ic=p=>`<svg viewBox="0 0 44 44" fill="none" stroke="var(--accT)" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round">${p}</svg>`;
const feats=[
['Arrival alerts',"Know when they reach school, practice or Grandpa's, without asking.",'<circle cx="22" cy="20" r="12" stroke-dasharray="4 4"/><circle cx="22" cy="20" r="3"/><path d="M22 32v8"/>'],
["I'm OK check-in",'One tap tells the family you are fine, with where you are.','<circle cx="22" cy="22" r="16"/><path d="M15 22l5 5 10-11"/>'],
['Low battery heads-up','If a phone is about to die, the family sees it and where it was last.','<rect x="8" y="14" width="26" height="16" rx="4"/><path d="M38 19v6M13 19v6"/>'],
['Get home safe','A trip with an arrival time. Late or stopped means a gentle nudge.','<path d="M8 34c8 0 6-12 14-12s6-12 14-12"/><circle cx="36" cy="10" r="3"/><circle cx="8" cy="34" r="3"/>'],
['Photos on the map','Drop a photo where it happened. Only your space can open it.','<rect x="8" y="10" width="28" height="22" rx="4"/><path d="M8 28l9-8 7 6 5-4 7 6"/>'],
['Chat and one calendar','Plans and pickups in one place, so nobody asks twice.','<rect x="8" y="10" width="28" height="26" rx="4"/><path d="M8 18h28M16 6v8M28 6v8"/>']];
document.getElementById('feat').innerHTML=feats.map(f=>`<div class="card rev">${ic(f[2])}<h3>${f[0]}</h3><p>${f[1]}</p></div>`).join('');
const rules=[['You see who sees you','Your profile lists every space and person who can see your location.'],['Pauses are never secret','Up to 8 hours for adults. Guardians can lock pausing for children. SOS always shares.'],['Nobody else gets in',"Zia staff can't open your map, chat, notes or photos. Exact location older than 24 hours is deleted."]];
document.getElementById('rules').innerHTML=rules.map(r=>`<div><b>${r[0]}</b><p>${r[1]}</p></div>`).join('');
const $=id=>document.getElementById(id);
const cl=(v,a=0,b=1)=>Math.max(a,Math.min(b,v)),lerp=(a,b,t)=>a+(b-a)*t,ease=t=>1-(1-t)**3;
const reduce=matchMedia('(prefers-reduced-motion: reduce)').matches;
const nav=$('nav'),story=$('story'),steps=[...document.querySelectorAll('.step')],bars=[...document.querySelectorAll('.bar i')],N=steps.length;

document.querySelectorAll('.mt').forEach(t=>{[...t.children].forEach(c=>{const d=c.cloneNode(true);d.setAttribute('aria-hidden','true');d.querySelector('img').alt='';t.appendChild(d)})});
const B=[[18,18,90,75,60],[18,143,90,60,28],[18,268,75,90,85],[18,393,60,75,40],[18,643,90,90,16],[18,893,90,60,85],[143,393,90,60,85],[143,643,60,90,16],[268,18,60,90,40],[268,393,75,60,16],[268,518,60,60,28],[268,893,60,90,40],[393,18,75,75,16],[393,143,60,60,28],[393,268,60,60,60],[393,768,60,75,60],[393,893,60,75,85],[518,18,60,60,28],[518,143,90,90,85],[643,18,60,90,40],[643,643,90,60,110],[643,893,90,60,110],[768,18,75,90,16],[768,393,75,75,85],[768,518,90,60,110],[768,893,60,90,16],[893,143,60,60,16],[893,393,90,60,16],[893,518,75,75,110],[893,768,60,75,40],[893,893,60,60,85]];
$('bl').innerHTML=B.map(b=>`<div class="bd" style="left:${b[0]}px;top:${b[1]}px;width:${b[2]}px;height:${b[3]}px;--h:${b[4]}"><i class="t"></i><i class="s"></i><i class="e"></i><i class="w"></i></div>`).join('');
const plane=$('plane'),viz=document.querySelector('.viz');
const K=['M','D','A','L','G'],TR={},TL={};
['M','D','A','L'].forEach(k=>{TR[k]=$('tr'+k);TL[k]=TR[k].getTotalLength();TR[k].style.strokeDasharray=TL[k];TR[k].style.strokeDashoffset=TL[k]});
const START={M:[230,250],D:[300,760],A:[720,240],L:[850,700],G:[150,840]};
const arrive={A:[0,.55],M:[.15,.75],D:[.3,.95],L:[.2,1]};
const fit=()=>Math.min(viz.clientWidth,viz.clientHeight)/1000;
function place(k,x,y){const p=$('p'+k),d=$('d'+k);p.style.left=(x-12)+'px';p.style.top=(y-160)+'px';d.style.left=(x-14)+'px';d.style.top=(y-14)+'px'}
function pin(el,id,dy){const r=$(id).getBoundingClientRect(),v=viz.getBoundingClientRect();el.style.transform=`translate(${r.left-v.left}px,${r.top-v.top+(dy||0)}px)`}
const status={M:['You · at work','On the way','Home'],D:['Driving','On the way','Home'],A:['At school','Walking home','Home'],L:['Bishan MRT','Get home safe · 8 min','Get home safe · 8 min'],G:['Home · Toa Payoh','Home · Toa Payoh','Home · Toa Payoh']};
function render(s,i){
  const t0=ease(cl(s/0.9)),f=fit();
  plane.style.transform=`translate(-50%,-50%) scale(${f*lerp(0.92,1.0,t0)}) rotateX(${lerp(0,56,t0)}deg) rotateZ(${lerp(0,-30,t0)}deg)`;
  plane.style.setProperty('--rise',t0);
  const t1=ease(cl((s-1)/0.6));plane.style.setProperty('--beam',t1);
  document.querySelectorAll('.lab').forEach(e=>e.style.opacity=t1);
  const t2=cl((s-2)/0.6)*(1-cl((s-2.85)/0.15));
  ['po1','po2'].forEach((id,j)=>{const e=$(id);e.style.opacity=t2;pin(e,'an'+(j+1),-(1-ease(cl((s-2-j*.15)/0.5)))*40)});
  const t3=cl((s-3)/0.85);let home=0;
  ['M','D','A','L'].forEach(k=>{const [a,b]=arrive[k];const u=ease(cl((t3-a)/(b-a)));TR[k].style.strokeDashoffset=TL[k]*(1-u);const pt=TR[k].getPointAtLength(TL[k]*u);place(k,pt.x,pt.y);
    if(u>=0.999&&k!=='L')home++;
    $('ls'+k).textContent=status[k][u>=.999?2:u>0?1:0];
    $('l'+k).style.display=(u>=.999&&k!=='A'&&k!=='L')?'none':''});
  const withA=['M','D'].filter(k=>$('l'+k).style.display==='none').map(k=>k==='M'?'Mum':'Dad');
  if(withA.length&&$('lsA').textContent==='Home')$('lsA').textContent='Home with '+withA.join(' and ');
  $('cn').textContent=home+' of 4';$('count').style.opacity=s>=3?1:0;
  $('glow').setAttribute('opacity',.35+home*.12);
  $('n1').classList.toggle('on',s>=3.5&&s<4);
  const t4=cl((s-4)/0.6);
  $('tint').style.opacity=t4;$('sosr').setAttribute('opacity',t4>0?1:0);$('help').setAttribute('opacity',t4);
  ['s1','s2'].forEach((id,k)=>{const q=(t4*1.4+k*.5)%1;$(id).setAttribute('r',30+q*220);$(id).setAttribute('opacity',t4>0?1-q:0)});
  $('pL').classList.toggle('sos',t4>0.05);$('lL').classList.toggle('sos',t4>0.05);
  if(t4>0.05)$('lsL').textContent='SOS · live';
  $('n2').classList.toggle('on',s>=4.15);
  K.forEach(k=>pin($('l'+k),'p'+k+'tip',0));
}
K.forEach(k=>$('p'+k).querySelector('.tip').id='p'+k+'tip');

let last=-1;
function frame(){
  nav.classList.toggle('solid',scrollY>20);
  const r=story.getBoundingClientRect();
  const p=reduce?0.999:cl(-r.top/(r.height-innerHeight));
  if(p===last)return;last=p;
  const s=p*N,i=Math.min(N-1,Math.floor(s));
  steps.forEach((e,k)=>e.classList.toggle('on',k===i));bars.forEach((e,k)=>e.classList.toggle('on',k===i));
  render(s,i);
}
let ticking=false;
addEventListener('scroll',()=>{if(!ticking){ticking=true;requestAnimationFrame(()=>{ticking=false;frame()})}},{passive:true});
addEventListener('resize',()=>{last=-1;frame()});
frame();
const io=new IntersectionObserver(es=>es.forEach(e=>{if(e.isIntersecting){e.target.classList.add('in');io.unobserve(e.target)}}),{threshold:.15});
document.querySelectorAll('.rev').forEach(e=>io.observe(e));
}
