{
const seed=[
 ["名無し","26/12/05(土)19:43:11","<span class=\"gt\">&gt;pode was born in these conditions</span><br>and he glows anyway",1264114],
 ["beanholder","26/12/05(土)19:44:02","one plant. a wooden floor. a few beans. that's all he had",1310228],
 ["the plant","26/12/05(土)19:44:48","the plant was there. the plant saw everything",1379502],
 ["ケロ助","26/12/05(土)19:45:37","those beans were his first meal",1510640],
 ["toadwatcher","26/12/05(土)19:45:59","<span class=\"gt\">&gt;his first meal</span><br>no. he's saving them",1558961],
 ["conditions enjoyer","26/12/05(土)19:46:40","been here since he was born. not going anywhere",1753562],
 ["沼の住人","26/12/05(土)19:47:20","you don't pick the conditions. the conditions pick pode",1892661]
];
let n=1892661;
const esc=s=>s.replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
const row=(nm,t,html,no)=>`<div><span class="ar">…</span><div class="rp"><div class="meta"><input type="checkbox" aria-label="select post"> <span class="nm">${nm}</span> ${t} No.${no}</div><blockquote>${html}</blockquote></div></div>`;
const box=document.getElementById('replies');
box.innerHTML=seed.map(r=>row(r[0],r[1],r[2],r[3])).join('');
const big=document.getElementById('big');
big.addEventListener('click',()=>big.classList.toggle('full'));
const day=['日','月','火','水','木','金','土'];
const p2=x=>String(x).padStart(2,'0');
document.getElementById('reply').addEventListener('submit',e=>{
  e.preventDefault();
  const tx=document.getElementById('tx'),nm=document.getElementById('nm');
  const v=tx.value.trim();if(!v)return;
  const d=new Date();
  const t=`${p2(d.getFullYear()%100)}/${p2(d.getMonth()+1)}/${p2(d.getDate())}(${day[d.getDay()]})${p2(d.getHours())}:${p2(d.getMinutes())}:${p2(d.getSeconds())}`;
  const body=esc(v).split('\n').map(l=>l.startsWith('&gt;')?`<span class="gt">${l}</span>`:l).join('<br>');
  box.insertAdjacentHTML('beforeend',row(esc(nm.value.trim()||'としあき'),t,body,(n+=1+Math.floor(Math.random()*400))));
  tx.value='';
});
}
