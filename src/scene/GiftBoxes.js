import * as THREE from 'three';

const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
const smoothstep = (a, b, x) => {
  const t = clamp((x - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
};

// 实体礼物盒：BoxGeometry 盒身 + 十字丝带 + 蝴蝶结，低面数实体网格。
// 树散开成星云时淡出隐藏，聚回树形时淡入出现，不跟粒子一起飞。
const BOX_DEFS = [
  { angle: 0.35, radius: 4.6, size: 0.85, color: 0xc0392b, ribbon: 0xf6d47b }, // 红盒 + 金丝带
  { angle: 1.25, radius: 4.0, size: 0.62, color: 0x1e7d46, ribbon: 0xf6d47b }, // 绿盒 + 金丝带
  { angle: 2.10, radius: 5.2, size: 0.75, color: 0xb03a2e, ribbon: 0xf5e6c8 }, // 红盒 + 白金丝带
  { angle: 3.00, radius: 4.3, size: 0.58, color: 0xe8c979, ribbon: 0xc0392b }, // 金盒 + 红丝带
  { angle: 3.90, radius: 5.4, size: 0.90, color: 0x1e7d46, ribbon: 0xf5e6c8 }, // 绿盒 + 白金丝带
  { angle: 4.90, radius: 4.4, size: 0.68, color: 0xc0392b, ribbon: 0xf6d47b }, // 红盒 + 金丝带
  { angle: 5.70, radius: 5.0, size: 0.55, color: 0xe8c979, ribbon: 0x1e7d46 }, // 金盒 + 绿丝带
  // 叠放在第 1 个大盒子顶上的小盒子
  { angle: 0.35, radius: 4.6, size: 0.45, color: 0xf5e6c8, ribbon: 0xc0392b, stackOn: 0 },
];

export class GiftBoxes {
  constructor() {
    this.group = new THREE.Group();
    this.materials = [];
    this.opacity = 1;

    // 实体网格需要光源：自带一组柔光，独立于粒子着色器。
    const ambient = new THREE.AmbientLight(0xfff2dd, 1.15);
    const key = new THREE.DirectionalLight(0xffe9b8, 1.6);
    key.position.set(6, 12, 8);
    const fill = new THREE.DirectionalLight(0x9fd8ff, 0.5);
    fill.position.set(-8, 6, -6);
    this.group.add(ambient, key, fill);

    this.boxGeom = new THREE.BoxGeometry(1, 1, 1);
    // 蝴蝶结：两个压扁的小球 + 中心小球
    this.bowGeom = new THREE.SphereGeometry(1, 10, 8);

    for (const def of BOX_DEFS) {
      this.group.add(this._makeBox(def));
    }
  }

  _mat(color, roughness = 0.55) {
    const mat = new THREE.MeshStandardMaterial({
      color,
      roughness,
      metalness: 0.15,
      transparent: true,
      opacity: 1,
    });
    this.materials.push(mat);
    return mat;
  }

  _makeBox(def) {
    const s = def.size;
    const box = new THREE.Group();
    const baseY = def.stackOn !== undefined
      ? BOX_DEFS[def.stackOn].size + s / 2 + 0.02
      : s / 2 + 0.02;

    const body = new THREE.Mesh(this.boxGeom, this._mat(def.color, 0.5));
    body.scale.setScalar(s);
    body.position.y = baseY;
    box.add(body);

    // 十字丝带：顶面两条交叉细长盒 + 四个侧面竖带
    const ribbonMat = this._mat(def.ribbon, 0.35);
    const rw = Math.max(0.06, s * 0.16);
    const topY = baseY + s / 2 + 0.012;
    const bandX = new THREE.Mesh(this.boxGeom, ribbonMat);
    bandX.scale.set(s + 0.02, 0.024, rw);
    bandX.position.y = topY;
    const bandZ = new THREE.Mesh(this.boxGeom, ribbonMat);
    bandZ.scale.set(rw, 0.024, s + 0.02);
    bandZ.position.y = topY;
    box.add(bandX, bandZ);
    for (const [sx, sz, vertical] of [
      [1, 0, false], [-1, 0, false], [0, 1, true], [0, -1, true],
    ]) {
      const strip = new THREE.Mesh(this.boxGeom, ribbonMat);
      if (vertical) {
        strip.scale.set(rw, s + 0.02, 0.024);
        strip.position.set(0, baseY, sz * (s / 2 + 0.012));
      } else {
        strip.scale.set(0.024, s + 0.02, rw);
        strip.position.set(sx * (s / 2 + 0.012), baseY, 0);
      }
      box.add(strip);
    }

    // 蝴蝶结：左右两瓣 + 中心结
    const bowMat = this._mat(def.ribbon, 0.3);
    const bowY = topY + 0.03;
    for (const dir of [-1, 1]) {
      const loop = new THREE.Mesh(this.bowGeom, bowMat);
      loop.scale.set(s * 0.16, s * 0.07, s * 0.10);
      loop.position.set(dir * s * 0.13, bowY + s * 0.03, 0);
      loop.rotation.z = dir * 0.5;
      box.add(loop);
    }
    const knot = new THREE.Mesh(this.bowGeom, bowMat);
    knot.scale.setScalar(s * 0.055);
    knot.position.y = bowY + s * 0.03;
    box.add(knot);

    box.position.set(def.radius * Math.cos(def.angle), 0, def.radius * Math.sin(def.angle));
    box.rotation.y = def.angle * 1.7 + (def.angle % 0.7) - 0.35;
    return box;
  }

  // scatter: 0 = 树形（盒子出现），1 = 星云（盒子淡出）
  update(scatterFactor) {
    const target = 1 - smoothstep(0.12, 0.62, scatterFactor);
    this.opacity += (target - this.opacity) * 0.12;
    if (this.opacity < 0.01) {
      this.opacity = 0;
      this.group.visible = false;
      return;
    }
    this.group.visible = true;
    for (const mat of this.materials) mat.opacity = this.opacity;
  }

  dispose() {
    this.boxGeom.dispose();
    this.bowGeom.dispose();
    for (const mat of this.materials) mat.dispose();
  }
}
