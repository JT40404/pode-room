{
const S=512,$=id=>document.getElementById(id);
const tv=$('tv'),pf=$('paint');
let ready=false;
function route(){const on=!tv||location.hash==='#paint';if(tv)tv.hidden=on;pf.hidden=!on;if(on&&!ready){ready=true;init();}}
addEventListener('hashchange',route);route();

function init(){
const B=$('b').getContext('2d'),P=$('p').getContext('2d',{willReadFrequently:true}),V=$('v').getContext('2d'),vc=$('v');
const pode=new Image();pode.src='/pode.webp';
let tool='pencil',size=1,fillMode=0,stamp='eye',pri='#000000',sec='#ffffff';
const undo=[],redo=[];
const ic={
 pencil:'<path d="M3 13l1-3 7-7 2 2-7 7zM3 13l3-1"/>',brush:'<path d="M9 2l5 5-5 4-4-4zM5 9c-3 0-2 4-4 5 3 1 6 0 6-3"/>',
 eraser:'<path d="M2 11l6-6 5 5-4 4H5zM5 8l5 5"/>',spray:'<path d="M6 7h5v8H6zM8 7V5h1v2"/><path d="M12 2h1M14 4h1M12 5h1M14 1h1" stroke-width="1.2"/>',
 fill:'<path d="M3 8l5-5 6 6-5 5zM3 8h11M14 10v3"/>',picker:'<path d="M12 2l2 2-8 8-3 1 1-3zM10 3l3 3"/>',
 line:'<path d="M2 14L14 2"/>',rect:'<path d="M2 4h12v9H2z"/>',ellipse:'<ellipse cx="8" cy="8.5" rx="6" ry="4.5"/>',
 text:'<path d="M3 3h10M8 3v11M6 14h4"/>',stamp:'<path d="M8 1l2 5h5l-4 3 2 5-5-3-5 3 2-5-4-3h5z"/>'};
const names={pencil:'Pencil',brush:'Brush',eraser:'Eraser (erases your drawing only)',spray:'Airbrush',fill:'Fill with colour',picker:'Pick colour',line:'Line',rect:'Rectangle',ellipse:'Ellipse',text:'Text',stamp:'pode stamp'};
const sizes={pencil:[2,4,8,12],brush:[4,9,16,26],eraser:[8,16,28,46],spray:[12,20,30,44],line:[2,4,7,11],rect:[2,4,7,11],ellipse:[2,4,7,11],text:[20,30,44,64],stamp:[.6,1,1.5,2.2]};
$('tools').innerHTML=Object.keys(ic).map(k=>`<button type="button" data-t="${k}" title="${names[k]}" aria-label="${names[k]}"><svg viewBox="0 0 16 16">${ic[k]}</svg></button>`).join('');
const pal=['#000000','#808080','#800000','#808000','#008000','#008080','#000080','#800080','#808040','#004040','#0080ff','#004080','#8000ff','#804000','#ffffff','#c0c0c0','#ff0000','#ffff00','#00ff00','#00ffff','#0000ff','#ff00ff','#ffff80','#00ff80','#80ffff','#8080ff','#ff0080','#ff8040'];
$('sw').innerHTML=pal.map(c=>`<button type="button" data-c="${c}" style="background:${c}" aria-label="colour ${c}"></button>`).join('');
const paintCur=()=>{$('c1').style.background=pri;$('c2').style.background=sec};paintCur();
$('sw').addEventListener('click',e=>{const c=e.target.dataset.c;if(c){pri=c;paintCur();}});
$('sw').addEventListener('contextmenu',e=>{const c=e.target.dataset.c;if(c){e.preventDefault();sec=c;paintCur();}});
$('cust').addEventListener('input',e=>{pri=e.target.value;paintCur();});
$('c2').addEventListener('click',()=>{[pri,sec]=[sec,pri];paintCur();});

function opts(){
 const o=$('opt');let h='';
 if(sizes[tool]&&tool!=='text'&&tool!=='stamp')h+=sizes[tool].map((s,i)=>`<button type="button" data-s="${i}" class="${i===size?'on':''}" aria-label="size ${i+1}"><span style="display:block;background:currentColor;width:${Math.min(40,6+i*8)}px;height:${Math.min(i*2+1,7)}px"></span></button>`).join('');
 if(tool==='rect'||tool==='ellipse')h+=['outline','outline + fill','fill'].map((s,i)=>`<button type="button" data-f="${i}" class="${i===fillMode?'on':''}" style="font-size:11px">${s}</button>`).join('');
 if(tool==='text')h+=`<input type="text" id="txt" value="pode" aria-label="text to place"><select id="tsz" aria-label="text size">${sizes.text.map((s,i)=>`<option value="${i}"${i===size?' selected':''}>${s}px</option>`).join('')}</select>`;
 if(tool==='stamp')h+=`<select id="stp" aria-label="stamp">${[['eye','pode eye'],['spot','spot'],['sparkle','sparkle'],['rock','bean'],['glow','glow ring']].map(([k,n])=>`<option value="${k}"${k===stamp?' selected':''}>${n}</option>`).join('')}</select>`+sizes.stamp.map((s,i)=>`<button type="button" data-s="${i}" class="${i===size?'on':''}" style="font-size:11px">${['S','M','L','XL'][i]}</button>`).join('');
 o.innerHTML=h;o.hidden=!h;
}
$('opt').addEventListener('click',e=>{const b=e.target.closest('button');if(!b)return;if(b.dataset.s)size=+b.dataset.s;if(b.dataset.f)fillMode=+b.dataset.f;opts();});
$('opt').addEventListener('change',e=>{if(e.target.id==='tsz')size=+e.target.value;if(e.target.id==='stp')stamp=e.target.value;});
function pick(t){tool=t;for(const b of document.querySelectorAll('#tools button'))b.classList.toggle('on',b.dataset.t===t);$('stat').textContent=names[t];if(size>3)size=1;opts();}
$('tools').addEventListener('click',e=>{const b=e.target.closest('button');if(b)pick(b.dataset.t);});
pick('pencil');

/* ---------- base layer ---------- */
const rnd=s=>()=>{s|=0;s=s+0x6D2B79F5|0;let t=Math.imul(s^s>>>15,1|s);t=t+Math.imul(t^t>>>7,61|t)^t;return((t^t>>>14)>>>0)/4294967296};
function cover(c,img,n){const w=img.naturalWidth||img.width,h=img.naturalHeight||img.height,m=Math.min(w,h);c.drawImage(img,(w-m)/2,(h-m)/2,m,m,0,0,n,n);}
function base(){
 B.clearRect(0,0,S,S);B.imageSmoothingEnabled=true;
 if(pode.complete)cover(B,pode,S);
}
function dot(c,x,y,rr,col){c.fillStyle=col;c.beginPath();c.arc(x,y,rr,0,7);c.fill();}
function sparkle(c,x,y,s,col){c.fillStyle=col;const w=Math.max(2,s/5);c.fillRect(x-s,y-w/2,2*s,w);c.fillRect(x-w/2,y-s,w,2*s);c.fillRect(x-s*.45,y-s*.45,w,w);c.fillRect(x+s*.45-w,y+s*.45-w,w,w);c.fillRect(x+s*.45-w,y-s*.45,w,w);c.fillRect(x-s*.45,y+s*.45-w,w,w);}
function rock(c,x,y,s){c.save();c.translate(x,y);c.rotate(.25);c.fillStyle='#7a4f2c';c.strokeStyle='#3d2612';c.lineWidth=Math.max(2,s/6);c.beginPath();c.ellipse(0,0,s,s*.58,0,0,7);c.fill();c.stroke();c.strokeStyle='rgba(40,22,8,.7)';c.lineWidth=Math.max(1.5,s/9);c.beginPath();c.moveTo(-s*.15,-s*.2);c.quadraticCurveTo(s*.05,0,-s*.1,s*.25);c.stroke();c.fillStyle='rgba(255,230,190,.22)';c.beginPath();c.ellipse(-s*.45,-s*.18,s*.28,s*.13,0,0,7);c.fill();c.restore();}
function eye(c,x,y,s){c.lineWidth=Math.max(2,s/6);c.strokeStyle='#000';c.fillStyle='#f5d90a';c.beginPath();c.arc(x,y,s,0,7);c.fill();c.stroke();dot(c,x,y,s*.32,'#000');}
function ring(c,x,y,s){const r=rnd(Math.round(x*7+y));['#fff6b0','#ffd400','#ffb300'].forEach((col,k)=>{c.beginPath();for(let t=0;t<=6.3;t+=.2){const rr=s*(1+k*.08)*(1+(r()-.5)*.08);c.lineTo(x+rr*Math.cos(t),y+rr*Math.sin(t)*1.1);}c.closePath();c.strokeStyle=col;c.lineWidth=k===1?4:2.5;c.stroke();});}
pode.onload=base;if(pode.complete)base();

/* ---------- paint layer ---------- */
const snap=()=>{undo.push(P.getImageData(0,0,S,S));if(undo.length>40)undo.shift();redo.length=0;};
$('bUndo').addEventListener('click',()=>{if(!undo.length)return;redo.push(P.getImageData(0,0,S,S));P.putImageData(undo.pop(),0,0);});
$('bRedo').addEventListener('click',()=>{if(!redo.length)return;undo.push(P.getImageData(0,0,S,S));P.putImageData(redo.pop(),0,0);});
$('bClear').addEventListener('click',()=>{snap();P.clearRect(0,0,S,S);});
addEventListener('keydown',e=>{if(pf.hidden||!(e.ctrlKey||e.metaKey))return;const k=e.key.toLowerCase();if(k==='z'){e.preventDefault();$(e.shiftKey?'bRedo':'bUndo').click();}if(k==='y'){e.preventDefault();$('bRedo').click();}});

const pos=e=>{const r=vc.getBoundingClientRect();return[Math.round((e.clientX-r.left)*S/r.width),Math.round((e.clientY-r.top)*S/r.height)];};
const comp=()=>{const c=document.createElement('canvas');c.width=c.height=S;const x=c.getContext('2d');x.fillStyle='#fff';x.fillRect(0,0,S,S);x.drawImage($('b'),0,0);x.drawImage($('p'),0,0);return c;};
const hex=h=>[parseInt(h.slice(1,3),16),parseInt(h.slice(3,5),16),parseInt(h.slice(5,7),16)];
function sq(x,y,col,s,erase){if(erase)P.clearRect(Math.round(x-s/2),Math.round(y-s/2),s,s);else{P.fillStyle=col;P.fillRect(Math.round(x-s/2),Math.round(y-s/2),s,s);}}
function bres(x0,y0,x1,y1,f){const dx=Math.abs(x1-x0),dy=-Math.abs(y1-y0),sx=x0<x1?1:-1,sy=y0<y1?1:-1;let e=dx+dy;for(let g=0;g<4000;g++){f(x0,y0);if(x0===x1&&y0===y1)break;const e2=2*e;if(e2>=dy){e+=dy;x0+=sx;}if(e2<=dx){e+=dx;y0+=sy;}}}
function flood(x,y,col){
 const cd=comp().getContext('2d').getImageData(0,0,S,S).data,pd=P.getImageData(0,0,S,S),q=pd.data,[R,G,Bl]=hex(col);
 const i0=y*S+x,tr=cd[4*i0],tg=cd[4*i0+1],tb=cd[4*i0+2],seen=new Uint8Array(S*S),st=[i0];
 while(st.length){const i=st.pop();if(seen[i])continue;seen[i]=1;
  if(Math.abs(cd[4*i]-tr)>44||Math.abs(cd[4*i+1]-tg)>44||Math.abs(cd[4*i+2]-tb)>44)continue;
  q[4*i]=R;q[4*i+1]=G;q[4*i+2]=Bl;q[4*i+3]=255;const xx=i%S;
  if(xx>0)st.push(i-1);if(xx<S-1)st.push(i+1);if(i>=S)st.push(i-S);if(i<S*S-S)st.push(i+S);}
 P.putImageData(pd,0,0);
}
function shape(c,t,x0,y0,x1,y1,col,col2){
 c.lineWidth=sizes[t][size];c.strokeStyle=col;c.fillStyle=col2;c.lineCap='square';c.lineJoin='miter';c.beginPath();
 if(t==='line'){c.moveTo(x0,y0);c.lineTo(x1,y1);c.stroke();return;}
 if(t==='rect')c.rect(Math.min(x0,x1),Math.min(y0,y1),Math.abs(x1-x0),Math.abs(y1-y0));
 else c.ellipse((x0+x1)/2,(y0+y1)/2,Math.abs(x1-x0)/2,Math.abs(y1-y0)/2,0,0,7);
 if(fillMode===2){c.fillStyle=col;c.fill();return;}
 if(fillMode===1)c.fill();c.stroke();
}
let down=false,lx=0,ly=0,sx0=0,sy0=0,col='#000',col2='#fff',sprayT=0;
function spray(){const s=sizes.spray[size];P.fillStyle=col;for(let k=0;k<Math.round(s*.9);k++){const t=Math.random()*7,rr=Math.random()*s;P.fillRect(Math.round(lx+Math.cos(t)*rr),Math.round(ly+Math.sin(t)*rr),2,2);}}
vc.addEventListener('contextmenu',e=>e.preventDefault());
vc.addEventListener('pointerdown',e=>{
 e.preventDefault();const[x,y]=pos(e),alt=e.button===2;col=alt?sec:pri;col2=alt?pri:sec;lx=sx0=x;ly=sy0=y;
 if(tool==='picker'){const d=comp().getContext('2d').getImageData(x,y,1,1).data,h='#'+[d[0],d[1],d[2]].map(v=>v.toString(16).padStart(2,'0')).join('');if(alt)sec=h;else pri=h;paintCur();pick('pencil');return;}
 snap();
 if(tool==='fill'){flood(Math.min(S-1,Math.max(0,x)),Math.min(S-1,Math.max(0,y)),col);return;}
 if(tool==='text'){const t=($('txt')?.value||'').trim();if(!t){$('stat').textContent='Type some text in the box first';undo.pop();return;}P.fillStyle=col;P.textBaseline='top';P.font=`bold ${sizes.text[size]}px "Comic Sans MS","Chalkboard SE","Comic Neue",cursive`;P.fillText(t,x,y);return;}
 if(tool==='stamp'){const k=sizes.stamp[size];({eye:()=>eye(P,x,y,22*k),spot:()=>dot(P,x,y,9*k,'rgba(88,56,28,.9)'),sparkle:()=>sparkle(P,x,y,16*k,col==='#000000'?'#ffe24a':col),rock:()=>rock(P,x,y,18*k),glow:()=>ring(P,x,y,70*k)})[stamp]();return;}
 down=true;vc.setPointerCapture(e.pointerId);
 if(tool==='pencil'||tool==='eraser')sq(x,y,col,sizes[tool][size],tool==='eraser');
 if(tool==='brush'){P.fillStyle=col;dot(P,x,y,sizes.brush[size]/2,col);}
 if(tool==='spray'){spray();sprayT=setInterval(spray,35);}
});
vc.addEventListener('pointermove',e=>{
 const[x,y]=pos(e);$('xy').textContent=`${Math.max(0,x)}, ${Math.max(0,y)}`;if(!down)return;
 if(tool==='pencil'||tool==='eraser'){const s=sizes[tool][size];bres(lx,ly,x,y,(a,b)=>sq(a,b,col,s,tool==='eraser'));}
 else if(tool==='brush'){P.strokeStyle=col;P.lineWidth=sizes.brush[size];P.lineCap=P.lineJoin='round';P.beginPath();P.moveTo(lx,ly);P.lineTo(x,y);P.stroke();}
 else if(tool==='line'||tool==='rect'||tool==='ellipse'){V.clearRect(0,0,S,S);shape(V,tool,sx0,sy0,x,y,col,col2);}
 lx=x;ly=y;
});
const end=e=>{if(!down)return;down=false;clearInterval(sprayT);
 if(tool==='line'||tool==='rect'||tool==='ellipse'){V.clearRect(0,0,S,S);const[x,y]=pos(e);shape(P,tool,sx0,sy0,x,y,col,col2);}};
vc.addEventListener('pointerup',end);vc.addEventListener('pointercancel',end);
vc.addEventListener('pointerleave',()=>{$('xy').textContent='';});

/* ---------- save ---------- */
let dl=null;
const getDl=async()=>{if(dl)return dl;if(!window.claude)return null;try{dl=await window.claude?.use?.('downloads');}catch(_){dl=null;}return dl;};
setTimeout(getDl,50);
function fallback(c){const w=$('outwrap');w.innerHTML='<p class="hint" style="margin-top:12px">right-click or long-press the picture to save it:</p>';const im=new Image();im.id='outimg';im.alt='your pode drawing';im.src=c.toDataURL('image/png');w.appendChild(im);}
$('bSave').addEventListener('click',async()=>{
 const c=comp();const blob=await new Promise(r=>c.toBlob(r,'image/png'));const d=await getDl();
 if(!window.claude&&blob){const a=document.createElement('a');a.href=URL.createObjectURL(blob);a.download='pode-paint.png';document.body.appendChild(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(a.href),4000);$('stat').textContent='Saved pode-paint.png';return;}
 if(!d||!blob){fallback(c);return;}
 try{await d.save({filename:'pode-paint.png',data:blob});$('stat').textContent='Saved pode-paint.png';}
 catch(err){const k=err&&err.code;if(k==='declined')$('stat').textContent='Save cancelled';else if(k==='rate_limited')$('stat').textContent='One sec, try again';else fallback(c);}
});
}
}
