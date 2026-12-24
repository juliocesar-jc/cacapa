import * as THREE from 'three';
import type { TableGeometry } from '../physics/table';
import { BACK, FRAME } from '../rules/cue';
import { CLOTHS, type Cloth } from './look';
import { clothTexture, woodTexture } from './textures';

/** Fura materiais nas caçapas (desenha a mesa como peças simples e recorta no shader). */
function punch(m: THREE.Material, g: TableGeometry, grow = 0) {
  const holes = g.pockets.map((p) => new THREE.Vector3(p.x, -p.y, p.r + grow));
  m.alphaToCoverage = true;
  m.onBeforeCompile = (s) => {
    s.uniforms.uHoles = { value: holes };
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec2 vHoleP;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvHoleP = (modelMatrix * vec4(position, 1.0)).xz;');
    s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec2 vHoleP;\nuniform vec3 uHoles[6];')
      .replace('#include <map_fragment>', `#include <map_fragment>
        for (int i = 0; i < 6; i++) {
          float hd = distance(vHoleP, uHoles[i].xy) - uHoles[i].z;
          float hw = max(fwidth(hd), 1e-5);
          diffuseColor.a *= clamp(hd / hw + 0.5, 0.0, 1.0);
        }
        if (diffuseColor.a < 0.01) discard;`);
  };
  m.customProgramCacheKey = () => 'punch';
  return m;
}

const P = (x: number, y: number, z: number) => new THREE.Vector3(x, z, -y);

export function buildTable(g: TableGeometry, cloth: Cloth): THREE.Group {
  const group = new THREE.Group();
  const { L, W, noseH, R } = g.spec;
  const hx = L / 2, hy = W / 2, top = noseH + 0.006;
  const color = CLOTHS[cloth];

  // Pano
  const cw = L + 2 * BACK, ch = W + 2 * BACK;
  const clothMat = punch(new THREE.MeshPhysicalMaterial({ map: clothTexture(g, cw, ch, color), roughness: 0.95, sheen: 0.12, sheenRoughness: 0.6, sheenColor: new THREE.Color(color).lerp(new THREE.Color('#fff'), 0.35) }), g);
  const bed = new THREE.Mesh(new THREE.PlaneGeometry(cw, ch), clothMat);
  bed.rotation.x = -Math.PI / 2;
  bed.receiveShadow = true;
  group.add(bed);

  // Tabelas: a linha da ponta segue exatamente a geometria da física.
  const cushMat = punch(new THREE.MeshPhysicalMaterial({ color: new THREE.Color(color).multiplyScalar(0.72), roughness: 0.92, sheen: 0.12, sheenRoughness: 0.6, sheenColor: new THREE.Color(color).lerp(new THREE.Color('#fff'), 0.35), side: THREE.DoubleSide }), g);
  for (let r = 0; r < 6; r++) {
    const [main, jawA, jawB] = g.segments.slice(r * 3, r * 3 + 3);
    const [arcA, arcB] = g.arcs.slice(r * 2, r * 2 + 2);
    const pts: { x: number; y: number; nx: number; ny: number }[] = [];
    const face = (s: typeof jawA, rev: boolean) => {
      const a = { x: s.x, y: s.y, nx: s.nx, ny: s.ny }, b = { x: s.x + s.dx * s.len, y: s.y + s.dy * s.len, nx: s.nx, ny: s.ny };
      return rev ? [b, a] : [a, b];
    };
    const arc = (c: typeof arcA, n0: { nx: number; ny: number }, n1: { nx: number; ny: number }) => {
      for (let i = 1; i < 10; i++) {
        let nx = n0.nx + ((n1.nx - n0.nx) * i) / 10, ny = n0.ny + ((n1.ny - n0.ny) * i) / 10;
        const l = Math.hypot(nx, ny);
        nx /= l; ny /= l;
        pts.push({ x: c.x + nx * c.r, y: c.y + ny * c.r, nx, ny });
      }
    };
    pts.push(...face(jawA, true));
    arc(arcA, jawA, main);
    pts.push(...face(main, false));
    arc(arcB, main, jawB);
    pts.push(...face(jawB, false));

    const pos: number[] = [], idx: number[] = [];
    const rows = pts.map((p) => {
      // Projeção no fundo da tabela, onde ela encontra a madeira.
      const back = main.nx !== 0 ? { x: -main.nx * (hx + BACK), y: p.y } : { x: p.x, y: -main.ny * (hy + BACK) };
      const deep = (back.x - p.x) * -main.nx + (back.y - p.y) * -main.ny;
      const b = deep > 0 ? back : { x: p.x, y: p.y };
      return [
        P(b.x, b.y, top), P(p.x - p.nx * 0.006, p.y - p.ny * 0.006, noseH + 0.0035), P(p.x, p.y, noseH + 0.0005), P(p.x, p.y, noseH - 0.004), P(p.x - p.nx * 0.009, p.y - p.ny * 0.009, 0),
      ];
    });
    rows.forEach((row) => row.forEach((v) => pos.push(v.x, v.y, v.z)));
    const K = 5;
    for (let i = 0; i + 1 < rows.length; i++) for (let k = 0; k + 1 < K; k++) {
      const a = i * K + k, b = a + 1, c = a + K, d = c + 1;
      idx.push(a, b, c, b, d, c);
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array((pos.length / 3) * 2), 2));
    geo.setIndex(idx);
    geo.computeVertexNormals();
    const mesh = new THREE.Mesh(geo, cushMat);
    mesh.castShadow = mesh.receiveShadow = true;
    group.add(mesh);
  }

  // Moldura de madeira
  const wood = punch(new THREE.MeshPhysicalMaterial({ map: woodTexture([92, 41, 20], 5, [1.6, 1.6]), roughness: 0.38, clearcoat: 0.55, clearcoatRoughness: 0.22 }), g, 0.004);
  const ox = hx + FRAME, oy = hy + FRAME, rad = 0.07;
  const shape = new THREE.Shape();
  shape.moveTo(-ox + rad, -oy);
  shape.lineTo(ox - rad, -oy); shape.quadraticCurveTo(ox, -oy, ox, -oy + rad);
  shape.lineTo(ox, oy - rad); shape.quadraticCurveTo(ox, oy, ox - rad, oy);
  shape.lineTo(-ox + rad, oy); shape.quadraticCurveTo(-ox, oy, -ox, oy - rad);
  shape.lineTo(-ox, -oy + rad); shape.quadraticCurveTo(-ox, -oy, -ox + rad, -oy);
  const inner = new THREE.Path();
  const ix = hx + BACK, iy = hy + BACK;
  inner.moveTo(-ix, -iy); inner.lineTo(-ix, iy); inner.lineTo(ix, iy); inner.lineTo(ix, -iy); inner.closePath();
  shape.holes.push(inner);
  const frame = new THREE.Mesh(new THREE.ExtrudeGeometry(shape, { depth: 0.1, bevelEnabled: true, bevelSize: 0.008, bevelThickness: 0.008, bevelOffset: -0.008, bevelSegments: 3, curveSegments: 10 }), wood);
  frame.rotation.x = -Math.PI / 2;
  frame.position.y = top - 0.108;
  frame.castShadow = frame.receiveShadow = true;
  group.add(frame);

  // Marcas de diamante
  const dia = new THREE.InstancedMesh(new THREE.CircleGeometry(0.0062, 20), new THREE.MeshStandardMaterial({ color: '#efe6cf', roughness: 0.3 }), 18);
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion().setFromEuler(new THREE.Euler(-Math.PI / 2, 0, 0)), one = new THREE.Vector3(1, 1, 1);
  let k = 0;
  const mid = (BACK + FRAME) / 2 + 0.006;
  for (let i = 1; i < 8; i++) if (i !== 4) for (const s of [1, -1]) dia.setMatrixAt(k++, m4.compose(P(-hx + (L * i) / 8, s * (hy + mid), top + 0.0006), q, one));
  for (let i = 1; i < 4; i++) for (const s of [1, -1]) dia.setMatrixAt(k++, m4.compose(P(s * (hx + mid), -hy + (W * i) / 4, top + 0.0006), q, one));
  group.add(dia);

  // Caçapas: copo de couro com aro
  const leather = new THREE.MeshStandardMaterial({ color: '#17100c', roughness: 0.85, side: THREE.DoubleSide });
  const brass = new THREE.MeshStandardMaterial({ color: '#b08a45', metalness: 0.9, roughness: 0.32 });
  const pit = new THREE.MeshBasicMaterial({ color: '#070504', side: THREE.DoubleSide });
  for (const p of g.pockets) {
    const cup = new THREE.Mesh(new THREE.CylinderGeometry(p.r, p.r * 0.86, 0.15, 36, 1, true), pit);
    cup.position.copy(P(p.x, p.y, -0.075));
    const floor = new THREE.Mesh(new THREE.CircleGeometry(p.r, 28), pit);
    floor.rotation.x = -Math.PI / 2;
    floor.position.copy(P(p.x, p.y, -0.13));
    // Meio copo acima do pano, do lado de fora da mesa.
    const out = Math.atan2(p.x === 0 ? 0 : Math.sign(p.x), -Math.sign(p.y));
    const wide = p.x === 0 ? Math.PI : Math.PI * 1.12;
    const lip = new THREE.Mesh(new THREE.CylinderGeometry(p.r + 0.002, p.r + 0.002, top, 32, 1, true, out - wide / 2, wide), leather);
    lip.position.copy(P(p.x, p.y, top / 2));
    const ring = new THREE.Mesh(new THREE.TorusGeometry(p.r + 0.004, 0.0042, 10, 40, wide), brass);
    ring.rotation.set(-Math.PI / 2, 0, 0);
    ring.rotation.z = Math.atan2(p.y, p.x === 0 ? 0 : p.x) - wide / 2;
    if (p.x !== 0) ring.rotation.z = Math.atan2(Math.sign(p.y), Math.sign(p.x)) - wide / 2;
    ring.position.copy(P(p.x, p.y, top + 0.001));
    ring.castShadow = true;
    group.add(cup, floor, lip, ring);
  }

  // Corpo e pés
  const dark = new THREE.MeshStandardMaterial({ map: woodTexture([58, 25, 13], 9, [2, 0.5]), roughness: 0.55 });
  const skirt = (w: number, d: number, x: number, y: number) => {
    const b = new THREE.Mesh(new THREE.BoxGeometry(w, 0.17, d), dark);
    b.position.copy(P(x, y, -0.145));
    b.castShadow = b.receiveShadow = true;
    group.add(b);
  };
  skirt(L + 0.29, 0.02, 0, hy + 0.147);
  skirt(L + 0.29, 0.02, 0, -hy - 0.147);
  skirt(0.02, W + 0.29, hx + 0.147, 0);
  skirt(0.02, W + 0.29, -hx - 0.147, 0);
  const legGeo = new THREE.CylinderGeometry(0.075, 0.05, 0.62, 20);
  for (const sx of [-1, 1]) for (const sy of [-1, 1]) {
    const leg = new THREE.Mesh(legGeo, dark);
    leg.position.copy(P(sx * (hx - 0.16), sy * (hy - 0.06), -0.52));
    leg.castShadow = true;
    group.add(leg);
  }
  void R;
  return group;
}
