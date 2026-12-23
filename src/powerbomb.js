// pode powerbomb: boots the game, or shows a note when this browser can't draw 3D
const stage = document.getElementById('pbStage');
stage.style.height = Math.round(stage.clientWidth * 9 / 16) + 'px';

function noGame() {
  stage.style.height = Math.round(stage.clientWidth * 9 / 16) + 'px';
  const hudEl = stage.querySelector('.pb-hud'); if (hudEl) hudEl.style.display = 'none';
  const card = document.getElementById('pbStart');
  card.hidden = false;
  card.className = 'pb-card';
  card.replaceChildren();
  const h = document.createElement('h2'); h.textContent = 'pode powerbomb';
  const p1 = document.createElement('p'); p1.textContent = "this browser can't run 3D graphics, so the game can't start here.";
  const p2 = document.createElement('p'); p2.textContent = 'try a recent Chrome, Firefox, Edge or Safari, with hardware acceleration turned on.';
  card.append(h, p1, p2);
}
function webgl() {
  try {
    const c = document.createElement('canvas');
    return !!(window.WebGLRenderingContext && (c.getContext('webgl2') || c.getContext('webgl')));
  } catch { return false; }
}
if (!webgl()) noGame();
else import('./pb/game.js').catch((e) => { console.error(e); noGame(); });
