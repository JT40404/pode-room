{const b=document.getElementById('cab'),t=document.getElementById('ca').textContent;
b.addEventListener('click',async()=>{let ok=false;try{await navigator.clipboard.writeText(t);ok=true;}catch(_){try{const r=document.createRange();r.selectNodeContents(document.getElementById('ca'));const s=getSelection();s.removeAllRanges();s.addRange(r);ok=document.execCommand('copy');}catch(_){}}
b.textContent=ok?'copied!':'selected – press ctrl+c';setTimeout(()=>b.textContent='copy',1800);});}
