/**
 * 树身：几万颗发光颗粒组成的锥形树体 + 顶端星星。
 *
 * 和原版最大的区别在这里：原版用 1500 个实体方块/球堆一棵树，远看是稀疏的点阵；
 * 现在树体是一整块点精灵（Points），单次 draw call 就能画 5 万颗，
 * 位置在 GPU 上算，JS 每帧只更新几个 uniform。
 *
 * 粒子的分布也有意做得「实」：
 *   - 锥体内部填充（不是只贴一层皮），近看有体积
 *   - 轮廓带 7 层正弦起伏，像一层层松枝
 *   - 外圈往下垂一点，模仿枝条自重
 *   - 7% 的颗粒沿螺旋缠绕成彩灯串
 */
import * as THREE from 'three';
import { CONFIG, STATE } from './config.js';
import { camera, mainGroup } from './scene.js';
import { getTheme, onThemeChange } from './theme.js';

let geometry = null;
let material = null;
let points = null;
let star = null;

/** 换色时要重算的属性，存成普通数组方便遍历 */
let mixAttr = null;
let accentAttr = null;

const _color = new THREE.Color();

export function buildTreeBody() {
    const count = CONFIG.counts.body;
    const H = CONFIG.tree.height;

    const tree = new Float32Array(count * 3);
    const scatter = new Float32Array(count * 3);
    const size = new Float32Array(count);
    const phase = new Float32Array(count);
    const rand = new Float32Array(count);
    const mix = new Float32Array(count);
    const accent = new Float32Array(count);
    const color = new Float32Array(count * 3);

    const garlandCount = Math.floor(count * CONFIG.tree.garlandRatio);
    const trunkCount = Math.floor(count * 0.02);
    const garlandOffset = count - garlandCount;
    const trunkOffset = garlandOffset - trunkCount;

    for (let i = 0; i < count; i++) {
        const i3 = i * 3;

        if (i >= garlandOffset) {
            // 彩灯串：沿树身缠几圈，半径贴着轮廓
            const g = (i - garlandOffset) / garlandCount;
            const t = 0.06 + g * 0.86;
            const r = radiusAt(t) * 0.99;
            const a = g * Math.PI * 2 * CONFIG.tree.garlandTurns + Math.PI * 0.25;
            tree[i3] = Math.cos(a) * r;
            tree[i3 + 1] = -H / 2 + 2.0 + t * H * 0.93;
            tree[i3 + 2] = Math.sin(a) * r;
            mix[i] = 0.95;
            accent[i] = 0.7;
            size[i] = 0.8 + Math.random() * 0.5;
        } else if (i >= trunkOffset) {
            sampleTrunk(i3, tree, mix, accent, size);
        } else {
            sampleBody(i3, tree, mix, accent, size);
        }

        // 散开位置：一个大球壳。半径要比树大不少，
        // 否则炸开瞬间粒子全糊在镜头前面，看成一片大色块
        const sr = 20 + Math.random() * 26;
        const sth = Math.random() * Math.PI * 2;
        const sph = Math.acos(2 * Math.random() - 1);
        scatter[i3] = sr * Math.sin(sph) * Math.cos(sth);
        scatter[i3 + 1] = sr * Math.cos(sph) * 0.75;
        scatter[i3 + 2] = sr * Math.sin(sph) * Math.sin(sth);

        phase[i] = Math.random() * Math.PI * 2;
        rand[i] = Math.random();
        if (!size[i]) size[i] = 0.4 + Math.random() * 0.6;
    }

    geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(tree, 3));
    geometry.setAttribute('aScatter', new THREE.BufferAttribute(scatter, 3));
    geometry.setAttribute('aSize', new THREE.BufferAttribute(size, 1));
    geometry.setAttribute('aPhase', new THREE.BufferAttribute(phase, 1));
    geometry.setAttribute('aRand', new THREE.BufferAttribute(rand, 1));
    geometry.setAttribute('color', new THREE.BufferAttribute(color, 3));

    mixAttr = mix;
    accentAttr = accent;

    material = new THREE.ShaderMaterial({
        transparent: true,
        depthWrite: false,
        depthTest: true,
        blending: THREE.AdditiveBlending,
        vertexColors: true,
        uniforms: {
            uProgress: { value: 0 },
            uScatter: { value: 0 },
            uTime: { value: 0 },
            uSize: { value: 0.42 },
            uFocusDim: { value: 0 },
            uPixelRatio: { value: Math.min(window.devicePixelRatio, CONFIG.pixelRatio) },
        },
        vertexShader: /* glsl */ `
            attribute vec3 aScatter;
            attribute float aSize;
            attribute float aPhase;
            attribute float aRand;
            varying vec3 vColor;
            varying float vAlpha;

            uniform float uProgress;
            uniform float uScatter;
            uniform float uTime;
            uniform float uSize;
            uniform float uFocusDim;
            uniform float uPixelRatio;

            void main() {
                // 生长：按 aRand 错峰，从散开的星云收拢成树
                float delay = aRand * 0.55;
                float grow = clamp((uProgress - delay) / max(1.0 - delay, 0.001), 0.0, 1.0);
                grow = grow * grow * (3.0 - 2.0 * grow);

                vec3 pos = mix(aScatter, position, grow);
                pos = mix(pos, aScatter, uScatter);

                // 轻微呼吸，静止的树也不会像一张贴图
                float t = uTime;
                pos.x += sin(t * 0.8 + aPhase * 6.2831) * 0.07;
                pos.y += cos(t * 0.65 + aPhase * 4.7124) * 0.05;
                pos.z += sin(t * 0.9 + aPhase * 5.1) * 0.07;

                vec4 mv = modelViewMatrix * vec4(pos, 1.0);
                gl_Position = projectionMatrix * mv;

                float twinkle = 0.62 + 0.38 * sin(t * 2.2 + aPhase * 24.0);
                float shrink = mix(0.45, 1.0, grow);
                float sz = aSize * uSize * shrink * (1.0 + 0.5 * uScatter) * (0.8 + 0.4 * twinkle);
                gl_PointSize = clamp(sz * uPixelRatio * (240.0 / max(-mv.z, 1.0)), 1.0, 40.0);

                vColor = color * (0.72 + 0.55 * twinkle);
                vAlpha = smoothstep(0.0, 0.12, grow) * (0.85 - 0.25 * uScatter) * (1.0 - 0.55 * uFocusDim);
            }
        `,
        fragmentShader: /* glsl */ `
            varying vec3 vColor;
            varying float vAlpha;

            void main() {
                vec2 d = gl_PointCoord - 0.5;
                float r = length(d);
                if (r > 0.5) discard;
                float core = smoothstep(0.5, 0.0, r);
                float glow = pow(core, 2.6);
                vec3 col = vColor * (0.28 + 0.9 * glow);
                gl_FragColor = vec4(col, vAlpha * (0.05 + 0.42 * glow));
            }
        `,
    });

    points = new THREE.Points(geometry, material);
    points.frustumCulled = false;
    mainGroup.add(points);

    star = createStar();
    mainGroup.add(star);

    applyBodyColors(getTheme());

    // 换色时只重算颜色属性，不重建几何
    onThemeChange(applyBodyColors);

    return points;
}

/**
 * 取一个树体颗粒。
 *
 * 形状靠三件事撑起来：
 *   1. 半径按层做台阶（每层从下往上收 14%，到下一层重新张开）→ 一层层松枝
 *   2. 颗粒强烈贴表面 → 轮廓清楚，不是一个发光的绒球
 *   3. 层底缘的颗粒往下垂 → 枝头压下来的重量感
 * 内部只留两成填充，用来挡住「空心」的感觉。
 */
function sampleBody(i3, tree, mix, accent, size) {
    const i = i3 / 3;
    const H = CONFIG.tree.height;
    const { tiers, droop } = CONFIG.tree;

    const t = Math.pow(Math.random(), 0.88);
    const y = -H / 2 + 2.0 + t * H * 0.93;

    const tierIndex = t * tiers;
    const tierFrac = tierIndex - Math.floor(tierIndex);

    const rMax = radiusAt(t);

    let radial = Math.pow(Math.random(), 0.32);
    if (Math.random() < 0.2) radial *= 0.2 + Math.random() * 0.6;

    // 一成颗粒钉在边缘当枝条尖
    const isTip = radial > 0.6 && Math.random() < 0.1;
    if (isTip) radial = 0.93 + Math.random() * 0.09;

    let r = rMax * radial;
    if (radial > 0.85) r *= 1 + (Math.random() - 0.5) * 0.2;

    const a = Math.random() * Math.PI * 2;

    // 层底缘、外圈垂得最多
    const drop = droop * radial * (1 - tierFrac * 0.6) * (0.4 + Math.random() * 0.6) * (1 - t * 0.4);

    tree[i3] = Math.cos(a) * r;
    tree[i3 + 1] = y - drop;
    tree[i3 + 2] = Math.sin(a) * r;

    mix[i] = 0.05 + radial * 0.95 * (0.85 + Math.random() * 0.3);
    accent[i] = isTip ? 0.5 : Math.random() > 0.96 ? 0.3 : 0;
    size[i] = isTip ? 0.75 + Math.random() * 0.6 : 0.3 + Math.random() * 0.5;
}

/** 主干：一根细柱子，被枝叶挡住大半，但能撑住「树站在地上」的感觉 */
function sampleTrunk(i3, tree, mix, accent, size) {
    const i = i3 / 3;
    const H = CONFIG.tree.height;
    const a = Math.random() * Math.PI * 2;
    const r = Math.random() * 0.35;

    tree[i3] = Math.cos(a) * r;
    tree[i3 + 1] = -H / 2 - 0.5 + Math.random() * (H * 0.1 + 0.5);
    tree[i3 + 2] = Math.sin(a) * r;

    mix[i] = 0.04;
    accent[i] = 0;
    size[i] = 0.28 + Math.random() * 0.28;
}

/** 树在高度 t 处的半径：锥形收束 × 分层台阶。 */
function radiusAt(t) {
    const { radius, tiers, tierDepth } = CONFIG.tree;
    const taper = Math.pow(Math.max(1 - t, 0), 1.04);

    const tierIndex = t * tiers;
    const tierFrac = tierIndex - Math.floor(tierIndex);
    const step = 1 - tierDepth * tierFrac;

    return radius * taper * step;
}

/** 按当前调色板重算每颗颗粒的颜色。 */
function applyBodyColors(palette) {
    if (!geometry) return;
    const p = palette || getTheme();
    const color = geometry.attributes.color.array;
    const count = CONFIG.counts.body;

    for (let i = 0; i < count; i++) {
        const i3 = i * 3;
        _color.copy(p.deep).lerp(p.core, Math.min(mixAttr[i], 1));

        if (accentAttr[i] > 0.6) {
            _color.lerp(p.bright, 0.6);          // 彩灯串：偏白的热点
        } else if (accentAttr[i] > 0.3) {
            _color.lerp(p.accent, 0.7);          // 零星点缀色
        }

        color[i3] = _color.r;
        color[i3 + 1] = _color.g;
        color[i3 + 2] = _color.b;
    }

    geometry.attributes.color.needsUpdate = true;

    if (star) {
        star.material.color.copy(p.star);
        star.material.emissive.copy(p.star);
    }
}

export function updateTreeBody(elapsed) {
    if (!material) return;
    material.uniforms.uTime.value = elapsed;
    material.uniforms.uProgress.value = STATE.grow;
    material.uniforms.uScatter.value = STATE.scatter;
    material.uniforms.uPixelRatio.value = Math.min(window.devicePixelRatio, CONFIG.pixelRatio);

    // 看照片的时候树直接压暗，由 STATE.focus 统一驱动，和照片的位移同步
    material.uniforms.uFocusDim.value = STATE.focus;

    if (star) {
        // 散开的时候星星也跟着散掉，不然中间会孤零零挂着一颗星
        const starScale = THREE.MathUtils.lerp(0, 1, Math.min(Math.max((STATE.grow - 0.75) / 0.25, 0), 1))
            * (1 - 0.85 * STATE.scatter);
        star.visible = starScale > 0.01;
        star.scale.setScalar(Math.max(starScale, 0.001));
        // 星星永远正对镜头，否则树自转到 90° 就只剩一片金条。
        // lookAt 会自己算上父级的旋转，比直接抄相机的四元数可靠。
        star.lookAt(camera.position);
        star.material.emissiveIntensity = 1.2 + 0.5 * Math.sin(elapsed * 1.8);
    }
}

function createStar() {
    const shape = new THREE.Shape();
    const points = 5;
    const outer = 1.05;
    const inner = 0.45;

    for (let i = 0; i < points * 2; i++) {
        const angle = (i * Math.PI) / points + Math.PI / 2;
        const r = i % 2 === 0 ? outer : inner;
        const x = Math.cos(angle) * r;
        const y = Math.sin(angle) * r;
        if (i === 0) shape.moveTo(x, y);
        else shape.lineTo(x, y);
    }
    shape.closePath();

    const geo = new THREE.ExtrudeGeometry(shape, {
        depth: 0.35,
        bevelEnabled: true,
        bevelThickness: 0.08,
        bevelSize: 0.08,
        bevelSegments: 2,
    });
    geo.center();

    const mat = new THREE.MeshStandardMaterial({
        color: 0xffdd88,
        emissive: 0xffaa33,
        emissiveIntensity: 1.2,
        metalness: 1,
        roughness: 0.05,
    });

    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.set(0, CONFIG.tree.height / 2 + 0.55, 0);
    return mesh;
}
