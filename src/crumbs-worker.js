// packing and reading crumbs takes a few seconds on big pictures, so it happens off to the side
import { pack, unpack } from './crumbs.js';
self.onmessage = ({ data: d }) => { try { const tick = (t) => self.postMessage({ id: d.id, tick: typeof t === 'number' ? t : 0 }), r = d.do === 'pack' ? pack({ ...d, tick }) : unpack(d.chunks, { tick }); self.postMessage({ id: d.id, r }, [r.bytes?.buffer, r.rgba?.buffer].filter(Boolean)); } catch (e) { self.postMessage({ id: d.id, err: String(e?.message || e) }); } };
