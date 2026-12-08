import * as THREE from 'three';
import { helixPoint, ribbonWidth } from './TreeParticles.js';

// 树体写实装饰：沿螺旋丝带挂彩球 + 螺旋灯带光点。
// 用 InstancedMesh（共 2 个 draw call），不碰粒子树的散开/聚拢核心逻辑；
// 树散开成星云时整体淡出，聚回树形时淡入。
const ORNAMENT_COLORS = [
  new THREE.Color(0xf6c453), // 金
  new THREE.Color(0xd23b2e), // 红
  new THREE.Color(0xf5f0e0), // 白
  new THREE.Color(0x2fae62), // 绿
];

function mulberry(seed) {
  let s = seed | 0 || 1;
  return () => {
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export class TreeOrnaments {
  constructor() {
    this.group = new THREE.Group();
    this.opacity = 0;

    const rand = mulberry(20261208);
    const dummy = new THREE.Object3D();
    const color = new THREE.Color();

    // 彩球：48 个，直径约 0.12–0.2，沿螺旋丝带外侧挂
    const orbGeom = new THREE.SphereGeometry(1, 12, 10);
    this.orbMat = new THREE.MeshStandardMaterial({
      roughness: 0.25,
      metalness: 0.55,
      transparent: true,
      opacity: 0,
    });
    this.orbs = new THREE.InstancedMesh(orbGeom, this.orbMat, 48);
    for (let i = 0; i < 48; i++) {
      const t = 0.05 + (i / 47) * 0.9 + (rand() - 0.5) * 0.02;
      const [mr, , y] = helixPoint(Math.min(0.97, Math.max(0.02, t)));
      const a = rand() * Math.PI * 2;
      const r = mr * Math.sqrt(0.45 + rand() * 0.55);
      const d = 0.12 + rand() * 0.08;
      dummy.position.set(r * Math.cos(a), y + (rand() - 0.5) * 0.15, r * Math.sin(a));
      dummy.scale.setScalar(d / 2);
      dummy.rotation.set(0, 0, 0);
      dummy.updateMatrix();
      this.orbs.setMatrixAt(i, dummy.matrix);
      color.copy(ORNAMENT_COLORS[i % ORNAMENT_COLORS.length]);
      color.multiplyScalar(0.85 + rand() * 0.3);
      this.orbs.setColorAt(i, color);
    }
    this.orbs.instanceMatrix.needsUpdate = true;
    if (this.orbs.instanceColor) this.orbs.instanceColor.needsUpdate = true;
    this.group.add(this.orbs);

    // 螺旋灯带光点：140 个暖金小光点，沿螺旋丝带走向
    const dotGeom = new THREE.SphereGeometry(1, 8, 6);
    this.dotMat = new THREE.MeshBasicMaterial({
      color: 0xffd98a,
      transparent: true,
      opacity: 0,
      toneMapped: false,
    });
    this.dots = new THREE.InstancedMesh(dotGeom, this.dotMat, 140);
    for (let i = 0; i < 140; i++) {
      const t = 0.02 + (i / 139) * 0.96;
      const [r0, a0, y0] = helixPoint(t);
      const w = ribbonWidth(t);
      const across = (rand() * 2 - 1) * w * 0.9;
      const r = r0 + across * 0.4;
      const a = a0 + (rand() - 0.5) * 0.05;
      const d = 0.05 + rand() * 0.05;
      dummy.position.set(r * Math.cos(a), y0 + across + (rand() - 0.5) * 0.06, r * Math.sin(a));
      dummy.scale.setScalar(d / 2);
      dummy.rotation.set(0, 0, 0);
      dummy.updateMatrix();
      this.dots.setMatrixAt(i, dummy.matrix);
      color.setHSL(0.09 + rand() * 0.04, 0.9, 0.55 + rand() * 0.25);
      this.dots.setColorAt(i, color);
    }
    this.dots.instanceMatrix.needsUpdate = true;
    if (this.dots.instanceColor) this.dots.instanceColor.needsUpdate = true;
    this.group.add(this.dots);

    // 彩球需要一点光：自带柔光（与礼物盒的光源互补）
    const ambient = new THREE.AmbientLight(0xfff2dd, 0.9);
    const key = new THREE.DirectionalLight(0xffe9b8, 1.1);
    key.position.set(-6, 14, 6);
    this.group.add(ambient, key);
  }

  // scatter: 0 = 树形（装饰出现），1 = 星云（装饰淡出）
  update(scatterFactor, introProgress = 1) {
    const target =
      (1 - THREE.MathUtils.smoothstep(scatterFactor, 0.12, 0.6)) *
      THREE.MathUtils.smoothstep(introProgress, 0.35, 0.9);
    this.opacity += (target - this.opacity) * 0.1;
    if (this.opacity < 0.01) {
      this.opacity = 0;
      this.group.visible = false;
      return;
    }
    this.group.visible = true;
    this.orbMat.opacity = this.opacity;
    this.dotMat.opacity = this.opacity;
  }

  dispose() {
    this.orbs.geometry.dispose();
    this.dots.geometry.dispose();
    this.orbMat.dispose();
    this.dotMat.dispose();
  }
}
