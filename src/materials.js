import * as THREE from 'three';

let gradient;
function toonGradient() {
  if (gradient) return gradient;
  // three flat bands = cel-shaded cartoon look
  const data = new Uint8Array([120, 195, 255]);
  gradient = new THREE.DataTexture(data, 3, 1, THREE.RedFormat);
  gradient.minFilter = gradient.magFilter = THREE.NearestFilter;
  gradient.generateMipmaps = false;
  gradient.needsUpdate = true;
  return gradient;
}

export function toon(color, extra = {}) {
  return new THREE.MeshToonMaterial({ color, gradientMap: toonGradient(), ...extra });
}

const OUTLINE_COLOR = new THREE.Color(0x15110c);
const cache = new Map();

/** inverted-hull outline: pushes vertices along their normals, draws back faces black */
function normalOutlineMaterial(thickness) {
  const key = thickness.toFixed(4);
  if (cache.has(key)) return cache.get(key);
  const m = new THREE.ShaderMaterial({
    uniforms: { t: { value: thickness }, c: { value: OUTLINE_COLOR } },
    vertexShader: /* glsl */ `
      uniform float t;
      void main() {
        vec3 p = position + normalize(normal) * t;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
      }`,
    fragmentShader: /* glsl */ `
      uniform vec3 c;
      void main() { gl_FragColor = vec4(c, 1.0); }`,
    side: THREE.BackSide,
  });
  cache.set(key, m);
  return m;
}

const scaleOutlineMat = new THREE.MeshBasicMaterial({ color: OUTLINE_COLOR, side: THREE.BackSide });

/**
 * Adds a black cartoon outline to a mesh.
 * mode 'normal' for smooth shapes (spheres, lathes, capsules), 'scale' for boxes.
 */
export function addOutline(mesh, worldThickness = 0.02, mode = 'normal') {
  let o;
  if (mode === 'scale') {
    const g = mesh.geometry;
    g.computeBoundingBox();
    const size = new THREE.Vector3();
    g.boundingBox.getSize(size);
    const center = new THREE.Vector3();
    g.boundingBox.getCenter(center);
    o = new THREE.Mesh(g, scaleOutlineMat);
    const s = mesh.scale;
    o.scale.set(
      1 + (2 * worldThickness) / Math.max(1e-4, size.x * Math.abs(s.x)),
      1 + (2 * worldThickness) / Math.max(1e-4, size.y * Math.abs(s.y)),
      1 + (2 * worldThickness) / Math.max(1e-4, size.z * Math.abs(s.z)),
    );
    // keep the hull centred on off-centre geometry
    o.position.set(center.x * (1 - o.scale.x), center.y * (1 - o.scale.y), center.z * (1 - o.scale.z));
  } else {
    const s = mesh.scale;
    const avg = (Math.abs(s.x) + Math.abs(s.y) + Math.abs(s.z)) / 3;
    o = new THREE.Mesh(mesh.geometry, normalOutlineMaterial(worldThickness / avg));
  }
  o.name = 'outline';
  o.raycast = () => {};
  o.castShadow = false;
  o.receiveShadow = false;
  mesh.add(o);
  return o;
}

export function canvasTexture(w, h, draw, { repeat = [1, 1], nearest = true } = {}) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(repeat[0], repeat[1]);
  if (nearest) t.magFilter = THREE.NearestFilter;
  t.anisotropy = 4;
  return t;
}

export function starTexture() {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = c.getContext('2d');
  const grd = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  grd.addColorStop(0, 'rgba(255,255,255,1)');
  grd.addColorStop(0.25, 'rgba(255,240,170,0.6)');
  grd.addColorStop(1, 'rgba(255,220,80,0)');
  g.fillStyle = grd;
  g.fillRect(0, 0, 64, 64);
  g.fillStyle = '#fff';
  g.fillRect(30, 4, 4, 56); // 4-point twinkle
  g.fillRect(4, 30, 56, 4);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

export function glowTexture() {
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const g = c.getContext('2d');
  const grd = g.createRadialGradient(64, 64, 0, 64, 64, 64);
  grd.addColorStop(0, 'rgba(255,215,70,0.9)');
  grd.addColorStop(0.45, 'rgba(255,200,50,0.35)');
  grd.addColorStop(1, 'rgba(255,190,40,0)');
  g.fillStyle = grd;
  g.fillRect(0, 0, 128, 128);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}
