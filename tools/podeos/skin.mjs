// writes skin.json for shape.py: pode's approved shape (api/_podeshape.js) as one skin. node skin.mjs
import {writeFileSync} from 'node:fs'; const S=await import('../../api/_podeshape.js'),K=await import('../../api/_skin.js'); const spec={parts:S.SHAPE_PARTS}, s=K.sort(spec), L=S.lookOf(spec), fs=Object.values(s.F);
const f=(x,y,z)=>{let m=1e9;for(const g of fs){const d=g.f(x,y,z);if(d<m)m=d}return m}; console.log(JSON.stringify(fs[0].box)); const bx=fs.map(g=>g.box); const lo=[0,1,2].map(i=>Math.min(...bx.map(b=>b.lo[i]))),hi=[0,1,2].map(i=>Math.max(...bx.map(b=>b.hi[i])));
const m=K.meshField(f,{lo,hi},5,{snap:false}); console.log(Object.keys(m),m.idx.length/3); const key=Object.keys(m).find(k=>/pos/.test(k));
writeFileSync('skin.json',JSON.stringify({pos:[...m[key]],idx:[...m.idx],eyes:L.eyes,spots:L.spots.list,lines:L.lines.map(l=>({path:l.path,mouth:l.mouth,id:l.id})),nostrils:L.nostrils})); console.log(L.lines.map(l=>[l.id,l.path.length]),L.spots.list.length,L.nostrils.length);
