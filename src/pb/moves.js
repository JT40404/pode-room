// pode learns how to move from how he moves in powerbomb. while a game runs this samples his game body (torso, thighs,
// shins: real physics joints) and boils it down to a small summary: his jumps (airtime, height, flips, how hard he lands),
// how far and how fast his hips and knees swing, how much he carries, throws and slings. at game over the summary goes to
// /api/moves, anonymously (no name, no wallet, nothing about the player), where it feeds his robot body design.
// players can switch it off (localStorage pbLearn = '0').
const TAU = Math.PI * 2;
const angle = (b) => 2 * Math.atan2(b.quaternion.z, b.quaternion.w); // the game is flat: everything turns about z
const wrap = (a) => { while (a > Math.PI) a -= TAU; while (a < -Math.PI) a += TAU; return a; };
export const GAME_HEIGHT = 1.31; // pode's game body, floor to the top of his head, in game units

export function learnOn() { try { return localStorage.getItem('pbLearn') !== '0'; } catch { return true; } }
export function setLearn(on) { try { localStorage.setItem('pbLearn', on ? '1' : '0'); } catch {} }

export function createMoves() {
  let s = null;
  const blank = () => ({ secs: 0, jumps: [], hip: [Infinity, -Infinity], knee: [Infinity, -Infinity], hipVel: 0, kneeVel: 0, spinVel: 0,
    carrySecs: 0, grabs: 0, throws: [], bombs: [], slings: 0, superSlings: 0, air: null, prev: null,
    // how the game went, for his game lab (counts only)
    t0: Date.now(), play: { chomps: 0, hits: 0, combos: 0, comboBest: 0, juggles: 0, jugMax: 0, ricochets: 0, perfects: 0, tables: 0, bosses: 0, qteHit: 0, qteMiss: 0, flyOuts: 0, stages: [] } });
  const o = {
    start() { s = blank(); },
    /** every frame of play in the room (not in space) */
    step(dt, game) {
      if (!s || !game || dt <= 0) return;
      const P = game.pode, S = game.state;
      s.secs += dt;
      if (P.held) s.carrySecs += dt;
      const tA = angle(P.torso);
      const now = {};
      for (const side of ['L', 'R']) {
        const th = P['thigh' + side], sh = P['shin' + side];
        if (!th || !sh) continue;
        const hip = wrap(angle(th) - tA), knee = wrap(angle(sh) - angle(th));
        now['h' + side] = hip; now['k' + side] = knee;
        s.hip[0] = Math.min(s.hip[0], hip); s.hip[1] = Math.max(s.hip[1], hip);
        s.knee[0] = Math.min(s.knee[0], knee); s.knee[1] = Math.max(s.knee[1], knee);
        if (s.prev && s.prev['h' + side] != null) {
          s.hipVel = Math.max(s.hipVel, Math.abs(wrap(hip - s.prev['h' + side])) / dt);
          s.kneeVel = Math.max(s.kneeVel, Math.abs(wrap(knee - s.prev['k' + side])) / dt);
        }
      }
      s.spinVel = Math.max(s.spinVel, Math.abs(P.torso.angularVelocity.z || 0));
      // a jump: from leaving the ground to landing, how long, how high, how far round, how hard the landing
      const y = P.torso.position.y, vy = P.torso.velocity.y;
      if (S.air && !s.air) s.air = { t: 0, y0: Math.min(y, 0.9), top: y, a0: tA, turned: 0, lastA: tA, vUp: Math.max(0, vy), vLand: 0 };
      if (s.air) {
        const a = s.air; a.t += dt; a.top = Math.max(a.top, y); a.vUp = Math.max(a.vUp, vy); a.turned += wrap(tA - a.lastA); a.lastA = tA; a.vLand = Math.min(a.vLand, vy);
        if (!S.air) {
          if (a.t > 0.15 && s.jumps.length < 80) s.jumps.push({ air: +a.t.toFixed(2), h: +Math.max(0, a.top - a.y0).toFixed(2), flips: +(Math.abs(a.turned) / TAU).toFixed(2), vUp: +a.vUp.toFixed(2), vLand: +(-a.vLand).toFixed(2) });
          s.air = null;
        }
      }
      s.prev = now;
    },
    event(t, d = {}) {
      if (!s) return;
      if (t === 'grab') s.grabs++;
      else if (t === 'throw' && s.throws.length < 60) s.throws.push(+Math.hypot(d.vx || 0, d.vy || 0).toFixed(2));
      else if (t === 'powerbomb' && s.bombs.length < 60) s.bombs.push(+(Math.abs(d.v) || 0).toFixed(2));
      else if (t === 'sling' || t === 'fling') s.slings++;
      else if (t === 'superSling') s.superSlings++;
      const P = s.play;
      if (t === 'chomp') P.chomps++;
      else if (t === 'spaceHit') P.hits++;
      else if (t === 'comboEnd' || t === 'comboBroken') { P.combos++; P.comboBest = Math.max(P.comboBest, d.n || 0); }
      else if (t === 'juggle') { P.juggles++; P.jugMax = Math.max(P.jugMax, d.n || 0); }
      else if (t === 'ricochet') P.ricochets++;
      else if (t === 'tableDown') P.tables++;
      else if (t === 'bossDown') P.bosses++;
      else if (t === 'qte') { if (d.hit) P.qteHit++; else P.qteMiss++; }
      else if (t === 'flyOut') P.flyOuts++;
      else if (t === 'stage' && d.name && P.stages.length < 12) P.stages.push(String(d.name));
      if (t === 'sling' && d.perfect) P.perfects++;
    },
    /** the game is over: the summary (or null if there wasn't enough play to learn from) */
    finish(end = {}) {
      if (!s || s.secs < 10) { s = null; return null; }
      const deg = (r) => Math.round((r * 180) / Math.PI);
      const out = {
        v: 1, secs: Math.round(s.secs), jumps: s.jumps,
        hip: isFinite(s.hip[0]) ? [deg(s.hip[0]), deg(s.hip[1])] : null, knee: isFinite(s.knee[0]) ? [deg(s.knee[0]), deg(s.knee[1])] : null,
        hipVel: deg(s.hipVel), kneeVel: deg(s.kneeVel), spinVel: deg(s.spinVel),
        carry: +(s.carrySecs / s.secs).toFixed(3), grabs: s.grabs, throws: s.throws, bombs: s.bombs, slings: s.slings, superSlings: s.superSlings,
        play: { ...s.play, secs: Math.round((Date.now() - s.t0) / 1000 - (end.paused || 0)), score: end.score || 0, cycle: end.cycle || 0, wave: end.wave || 0, how: end.how || 'eaten' },
      };
      s = null;
      return out;
    },
    /** send it, if the player hasn't switched learning off */
    send(summary, { api = '/api/moves', fetchImpl = (...a) => fetch(...a) } = {}) {
      if (!summary || !learnOn()) return Promise.resolve(false);
      return fetchImpl(api, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(summary), keepalive: true }).then((r) => r.ok).catch(() => false);
    },
    _state: () => s,
  };
  return o;
}
