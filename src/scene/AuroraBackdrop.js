import * as THREE from 'three';

// 极光夜空 + 远处雪山剪影：
// - 极光：环绕式圆柱内壁着色器，绿蓝光带缓慢流动，任何朝向都可见；
// - 雪山：地平线一圈低多边形锥体剪影 + 雪顶，克制、不遮树。
const AURORA_VS = /* glsl */ `
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`;

const AURORA_FS = /* glsl */ `
uniform float u_time;
varying vec2 vUv;

void main() {
  vec2 uv = vUv;
  // 两条上下起伏的极光带，随时间缓慢流动
  float band1 = 0.62 + 0.10 * sin(uv.x * 9.0 + u_time * 0.11)
              + 0.05 * sin(uv.x * 23.0 - u_time * 0.07);
  float band2 = 0.38 + 0.08 * sin(uv.x * 6.0 - u_time * 0.08 + 2.0)
              + 0.04 * sin(uv.x * 17.0 + u_time * 0.05);
  float d1 = abs(uv.y - band1);
  float d2 = abs(uv.y - band2);
  float glow1 = exp(-d1 * d1 * 260.0);
  float glow2 = exp(-d2 * d2 * 320.0);
  // 极光带内部做竖纹抖动，避免一片死色
  float streak = 0.75 + 0.25 * sin(uv.x * 90.0 + sin(uv.y * 30.0 + u_time * 0.2) * 2.0);
  vec3 teal = vec3(0.15, 0.95, 0.55);
  vec3 blue = vec3(0.20, 0.45, 1.00);
  vec3 col = teal * glow1 * streak + blue * glow2 * streak * 0.8;
  // 带外渐隐，只留上下两条光带（加色混合，带外完全透明）
  float mask = smoothstep(0.02, 0.25, uv.y) * (1.0 - smoothstep(0.72, 0.98, uv.y));
  gl_FragColor = vec4(col * 0.55, mask);
}
`;

export class AuroraBackdrop {
  constructor() {
    this.group = new THREE.Group();

    // 极光圆柱：半径 70（相机 far=180 内），高 34，顶部在 y≈26
    this.auroraMat = new THREE.ShaderMaterial({
      uniforms: { u_time: { value: 0 } },
      vertexShader: AURORA_VS,
      fragmentShader: AURORA_FS,
      side: THREE.BackSide,
      transparent: true,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const aurora = new THREE.Mesh(
      new THREE.CylinderGeometry(70, 70, 34, 64, 1, true),
      this.auroraMat
    );
    aurora.position.y = 9;
    aurora.renderOrder = -2;
    this.group.add(aurora);
    this.auroraGeom = aurora.geometry;

    // 雪山剪影：地平线一圈低多边形锥体，错落高低
    this.mountainMat = new THREE.MeshBasicMaterial({
      color: 0x0d2038,
      toneMapped: false,
    });
    this.snowMat = new THREE.MeshBasicMaterial({
      color: 0xbfd9ee,
      toneMapped: false,
    });
    this.mountainGeom = new THREE.ConeGeometry(1, 1, 5, 1);
    this.snowGeom = new THREE.ConeGeometry(1, 1, 5, 1);
    const peaks = [
      { a: 0.4, r: 52, h: 17, w: 15 },
      { a: 1.1, r: 55, h: 12, w: 11 },
      { a: 1.8, r: 50, h: 20, w: 18 },
      { a: 2.5, r: 54, h: 14, w: 12 },
      { a: 3.2, r: 51, h: 18, w: 16 },
      { a: 3.9, r: 55, h: 11, w: 10 },
      { a: 4.6, r: 52, h: 16, w: 14 },
      { a: 5.4, r: 54, h: 13, w: 12 },
      { a: 6.0, r: 50, h: 19, w: 17 },
    ];
    for (const p of peaks) {
      const m = new THREE.Mesh(this.mountainGeom, this.mountainMat);
      m.scale.set(p.w, p.h, p.w);
      m.position.set(p.r * Math.cos(p.a), p.h / 2 - 0.6, p.r * Math.sin(p.a));
      m.rotation.y = p.a;
      m.renderOrder = -1;
      this.group.add(m);
      // 雪顶：小一号的浅色锥体盖在山顶
      const snow = new THREE.Mesh(this.snowGeom, this.snowMat);
      const sh = p.h * 0.32;
      snow.scale.set(p.w * 0.32, sh, p.w * 0.32);
      snow.position.set(
        p.r * Math.cos(p.a),
        p.h - 0.6 - sh / 2 + p.h * 0.02,
        p.r * Math.sin(p.a)
      );
      snow.rotation.y = p.a;
      snow.renderOrder = -1;
      this.group.add(snow);
    }
  }

  update(elapsed) {
    this.auroraMat.uniforms.u_time.value = elapsed;
  }

  dispose() {
    this.auroraGeom.dispose();
    this.auroraMat.dispose();
    this.mountainGeom.dispose();
    this.snowGeom.dispose();
    this.mountainMat.dispose();
    this.snowMat.dispose();
  }
}
