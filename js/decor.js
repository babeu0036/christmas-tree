/**
 * 树周围的装饰：三层光环、环绕光点、地面光晕、漂浮光斑。
 *
 * 这些都不是必需品，但没有它们树就是孤零零杵在黑背景里。
 * 全部用加法混合（AdditiveBlending），所以不会挡住树，只会往外发光。
 */
import * as THREE from 'three';
import { CONFIG, STATE } from './config.js';
import { mainGroup } from './scene.js';
import { getTheme, onThemeChange } from './theme.js';

/** 每层光环：高度、半径、倾斜、转速 */
const RING_SPECS = [
    { y: -9.4, radius: 10.8, tilt: 0.05, speed: 0.34, opacity: 0.55 },
    { y: -3.2, radius: 8.9, tilt: -0.08, speed: -0.26, opacity: 0.42 },
    { y: 3.4, radius: 6.5, tilt: 0.11, speed: 0.42, opacity: 0.3 },
];

let rings = [];
let sparkSystem = null;
let orbSystem = null;
let baseGlow = null;
let group = null;

export function createDecor() {
    group = new THREE.Group();
    mainGroup.add(group);

    createBaseGlow();
    createRings();
    createSparks();
    createOrbs();

    applyDecorColors(getTheme());
    onThemeChange(applyDecorColors);
}

/* ---------- 地面光晕 ---------- */

function createBaseGlow() {
    const size = CONFIG.decor.baseGlow * 2.6;

    const geometry = new THREE.PlaneGeometry(size, size);
    const material = new THREE.MeshBasicMaterial({
        color: 0xffcc66,
        transparent: true,
        opacity: 0,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        map: radialTexture(),
    });

    baseGlow = new THREE.Mesh(geometry, material);
    baseGlow.rotation.x = -Math.PI / 2;
    baseGlow.position.y = -CONFIG.tree.height / 2 - 0.6;
    group.add(baseGlow);
}

/** 一张中间亮、边缘透明的圆形贴图，光晕和光斑共用。 */
function radialTexture() {
    const size = 128;
    const canvas = document.createElement('canvas');
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext('2d');

    const g = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
    g.addColorStop(0, 'rgba(255,255,255,1)');
    g.addColorStop(0.35, 'rgba(255,255,255,0.45)');
    g.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, size, size);

    const texture = new THREE.CanvasTexture(canvas);
    texture.colorSpace = THREE.SRGBColorSpace;
    return texture;
}

/* ---------- 光环 ---------- */

function createRings() {
    for (const spec of RING_SPECS) {
        // 外面的 pivot 负责水平自转，里面的 torus 负责倾斜 —— 两个旋转不打架
        const pivot = new THREE.Group();
        pivot.position.y = spec.y;

        const geometry = new THREE.TorusGeometry(spec.radius, 0.07, 8, 200);
        const material = new THREE.MeshBasicMaterial({
            color: 0xffcc66,
            transparent: true,
            opacity: 0,
            depthWrite: false,
            blending: THREE.AdditiveBlending,
        });

        const mesh = new THREE.Mesh(geometry, material);
        mesh.rotation.x = Math.PI / 2 + spec.tilt;

        pivot.add(mesh);
        group.add(pivot);

        rings.push({ pivot, mesh, spec });
    }
}

/* ---------- 环绕光点 ---------- */

function createSparks() {
    const perRing = CONFIG.decor.sparksPerRing;
    const count = perRing * RING_SPECS.length;

    const aRadius = new Float32Array(count);
    const aY = new Float32Array(count);
    const aTilt = new Float32Array(count);
    const aPhase = new Float32Array(count);
    const aSpeed = new Float32Array(count);
    const aSize = new Float32Array(count);
    const position = new Float32Array(count * 3);

    let i = 0;
    for (const spec of RING_SPECS) {
        for (let k = 0; k < perRing; k++, i++) {
            aRadius[i] = spec.radius + (Math.random() - 0.5) * 0.5;
            aY[i] = spec.y + (Math.random() - 0.5) * 0.35;
            aTilt[i] = spec.tilt;
            aPhase[i] = Math.random() * Math.PI * 2;
            aSpeed[i] = spec.speed * (0.7 + Math.random() * 0.9);
            aSize[i] = 0.5 + Math.random() * 1.1;
        }
    }

    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(position, 3));
    geometry.setAttribute('aRadius', new THREE.BufferAttribute(aRadius, 1));
    geometry.setAttribute('aY', new THREE.BufferAttribute(aY, 1));
    geometry.setAttribute('aTilt', new THREE.BufferAttribute(aTilt, 1));
    geometry.setAttribute('aPhase', new THREE.BufferAttribute(aPhase, 1));
    geometry.setAttribute('aSpeed', new THREE.BufferAttribute(aSpeed, 1));
    geometry.setAttribute('aSize', new THREE.BufferAttribute(aSize, 1));

    const material = new THREE.ShaderMaterial({
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        uniforms: {
            uTime: { value: 0 },
            uColor: { value: new THREE.Color(0xffeebb) },
            uPixelRatio: { value: Math.min(window.devicePixelRatio, CONFIG.pixelRatio) },
            uOpacity: { value: 0 },
        },
        vertexShader: /* glsl */ `
            attribute float aRadius;
            attribute float aY;
            attribute float aTilt;
            attribute float aPhase;
            attribute float aSpeed;
            attribute float aSize;

            uniform float uTime;
            uniform float uPixelRatio;
            uniform float uOpacity;

            varying float vAlpha;

            void main() {
                float ang = aPhase + uTime * aSpeed;
                float cx = cos(ang) * aRadius;
                float cz = sin(ang) * aRadius;

                // 绕 X 轴倾斜一点点，光环看起来才有厚度
                float c = cos(aTilt);
                float s = sin(aTilt);
                vec3 p = vec3(cx, aY - cz * s, cz * c);

                vec4 mv = modelViewMatrix * vec4(p, 1.0);
                gl_Position = projectionMatrix * mv;

                float tw = 0.45 + 0.55 * sin(uTime * 3.0 + aPhase * 12.0);
                gl_PointSize = clamp(aSize * uPixelRatio * (170.0 / max(-mv.z, 1.0)), 1.0, 22.0);
                vAlpha = uOpacity * tw;
            }
        `,
        fragmentShader: /* glsl */ `
            uniform vec3 uColor;
            varying float vAlpha;

            void main() {
                vec2 d = gl_PointCoord - 0.5;
                float r = length(d);
                if (r > 0.5) discard;
                float glow = pow(smoothstep(0.5, 0.0, r), 2.0);
                gl_FragColor = vec4(uColor * (0.7 + 0.9 * glow), vAlpha * (0.15 + 0.85 * glow));
            }
        `,
    });

    sparkSystem = new THREE.Points(geometry, material);
    sparkSystem.frustumCulled = false;
    group.add(sparkSystem);
}

/* ---------- 漂浮光斑 ---------- */

function createOrbs() {
    const count = CONFIG.decor.orbs;
    const position = new Float32Array(count * 3);
    const aPhase = new Float32Array(count);
    const aSize = new Float32Array(count);
    const aDrift = new Float32Array(count);

    for (let i = 0; i < count; i++) {
        const r = 11 + Math.random() * 11;
        const a = Math.random() * Math.PI * 2;
        position[i * 3] = Math.cos(a) * r;
        position[i * 3 + 1] = (Math.random() - 0.5) * CONFIG.tree.height * 1.15;
        position[i * 3 + 2] = Math.sin(a) * r;

        aPhase[i] = Math.random() * Math.PI * 2;
        aSize[i] = 1.5 + Math.random() * 4.5;
        aDrift[i] = 0.3 + Math.random() * 0.8;
    }

    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(position, 3));
    geometry.setAttribute('aPhase', new THREE.BufferAttribute(aPhase, 1));
    geometry.setAttribute('aSize', new THREE.BufferAttribute(aSize, 1));
    geometry.setAttribute('aDrift', new THREE.BufferAttribute(aDrift, 1));

    const material = new THREE.ShaderMaterial({
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        uniforms: {
            uTime: { value: 0 },
            uColor: { value: new THREE.Color(0xffeebb) },
            uPixelRatio: { value: Math.min(window.devicePixelRatio, CONFIG.pixelRatio) },
            uOpacity: { value: 0 },
        },
        vertexShader: /* glsl */ `
            attribute float aPhase;
            attribute float aSize;
            attribute float aDrift;

            uniform float uTime;
            uniform float uPixelRatio;
            uniform float uOpacity;

            varying float vAlpha;

            void main() {
                vec3 p = position;
                p.y += sin(uTime * 0.35 * aDrift + aPhase) * 1.6;
                p.x += cos(uTime * 0.22 * aDrift + aPhase * 1.7) * 0.9;
                p.z += sin(uTime * 0.28 * aDrift + aPhase * 2.3) * 0.9;

                vec4 mv = modelViewMatrix * vec4(p, 1.0);
                gl_Position = projectionMatrix * mv;

                float tw = 0.5 + 0.5 * sin(uTime * 0.9 + aPhase * 5.0);
                gl_PointSize = clamp(aSize * uPixelRatio * (260.0 / max(-mv.z, 1.0)), 1.0, 90.0);
                vAlpha = uOpacity * (0.25 + 0.5 * tw);
            }
        `,
        fragmentShader: /* glsl */ `
            uniform vec3 uColor;
            varying float vAlpha;

            void main() {
                vec2 d = gl_PointCoord - 0.5;
                float r = length(d);
                if (r > 0.5) discard;
                float glow = pow(smoothstep(0.5, 0.0, r), 1.6);
                gl_FragColor = vec4(uColor, vAlpha * glow * 0.55);
            }
        `,
    });

    orbSystem = new THREE.Points(geometry, material);
    orbSystem.frustumCulled = false;
    group.add(orbSystem);
}

/* ---------- 每帧 ---------- */

export function updateDecor(dt, elapsed) {
    if (!group) return;

    // 没生成完之前完全藏起来；散开时淡出
    const appear = THREE.MathUtils.clamp((STATE.grow - 0.35) / 0.5, 0, 1);
    const fade = appear * (1 - STATE.scatter * 0.9);

    for (const { pivot, spec } of rings) {
        pivot.rotation.y += spec.speed * dt;
        pivot.visible = fade > 0.01;
        pivot.children[0].material.opacity = spec.opacity * fade;
    }

    if (sparkSystem) {
        sparkSystem.material.uniforms.uTime.value = elapsed;
        sparkSystem.material.uniforms.uOpacity.value = fade * 0.9;
        sparkSystem.visible = fade > 0.01;
    }

    if (orbSystem) {
        orbSystem.material.uniforms.uTime.value = elapsed;
        orbSystem.material.uniforms.uOpacity.value = fade * 0.9;
        orbSystem.visible = fade > 0.01;
    }

    if (baseGlow) {
        baseGlow.material.opacity = 0.32 * fade * (0.85 + 0.15 * Math.sin(elapsed * 1.2));
        baseGlow.visible = fade > 0.01;
    }

    group.rotation.y = 0;
}

function applyDecorColors(palette) {
    if (!palette) return;

    for (const { mesh } of rings) {
        mesh.material.color.copy(palette.star).lerp(palette.core, 0.55);
    }
    if (sparkSystem) sparkSystem.material.uniforms.uColor.value.copy(palette.star);
    if (orbSystem) orbSystem.material.uniforms.uColor.value.copy(palette.star).lerp(palette.accent, 0.25);
    if (baseGlow) baseGlow.material.color.copy(palette.core);
}
