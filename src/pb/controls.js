// the simple controls: move, JUMP, GRAB and TRICK, the same on keyboard, controller and touch.
// this turns those few buttons into what the physics wants, depending on what's going on:
//   GRAB  not carrying:  grab the guy in front (he goes up over pode's head)
//         carrying, tap: throw him (at the table; hold ◀/▶ away from it to throw him at a guy; in the air it's a slam)
//         carrying, hold: heave him up and over. let go past the top and it's the over-the-top powerbomb
//         mid-flip, tap:  let go and the spin flings him
//   TRICK in the air: spin, and grab a trick (◀ ▶ ↓ ↑ pick which grab). on the ground it does nothing
//   in space: JUMP flies up, ↓ flies down, GRAB flings the fat dude, hold TRICK to whirl him and let go to sling him
export const HEAVE_AFTER = 0.22; // a GRAB held longer than this while carrying is a heave, not a throw

export function createControls() {
  let act = false, actAt = 0, fromGrab = false, actWasSpace = false;
  return {
    /** raw: { left, right, up, down, jump, action, trick } (held, 0/1). ctx: { held, air, spinning, facing }. now: seconds */
    room(raw, ctx, now) {
      const out = { q: 0, w: 0, o: 0, p: 0, left: raw.left ? 1 : 0, right: raw.right ? 1 : 0, down: raw.down ? 1 : 0, jump: raw.jump ? 1 : 0, arms: 0, trick: 0, spinL: 0, spinR: 0, grabPressed: false, throwPressed: false };
      if (raw.action && !act) { // pressed
        act = true; actAt = now; actWasSpace = false;
        fromGrab = !ctx.held;
        if (fromGrab) out.grabPressed = true;
      }
      if (raw.action && act && ctx.held && !fromGrab && now - actAt >= HEAVE_AFTER) out.arms = 1; // held: heave
      if (!raw.action && act) { // let go
        act = false;
        if (!fromGrab && ctx.held && now - actAt < HEAVE_AFTER && !actWasSpace) {
          if (ctx.air && ctx.spinning) out.grabPressed = true; // mid-flip: the spin flings him
          else out.throwPressed = true;
        }
        fromGrab = false;
      }
      if (raw.trick && ctx.air) { out.trick = 1; if ((ctx.facing || 1) < 0) out.spinL = 1; else out.spinR = 1; }
      return out;
    },
    space(raw, ctx = {}) {
      const press = raw.action && !act;
      if (raw.action && !act) { act = true; actWasSpace = true; }
      if (!raw.action) act = false;
      return { left: raw.left ? 1 : 0, right: raw.right ? 1 : 0, up: raw.jump || raw.up ? 1 : 0, down: raw.down ? 1 : 0, spin: raw.trick ? 1 : 0, spinDir: (ctx.facing || 1) < 0 ? 1 : -1, fling: !!press };
    },
    reset() { act = false; fromGrab = false; },
  };
}
