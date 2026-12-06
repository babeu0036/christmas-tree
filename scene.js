/**
 * Three.js 场景：渲染器、相机、灯光、Bloom 后期、鼠标轨道控制、远景星尘。
 *
 * 这里导出的 scene / camera / mainGroup 是 ES Module 的 live binding，
 * 其他模块 import 之后拿到的始终是 initScene() 赋值后的实例。
 */
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';

import { CONFIG, STATE } from './config.js';
import { getTheme } from './theme.js';

export let scene;
export let camera;
export let renderer;
export let composer;
export let controls;
/** 整棵树（树身颗粒 + 挂饰 + 照片）都挂在这里，方便整体旋转。 */
export let mainGroup;

export const clock = new THREE.Clock();

let bloomPass = null;
let backdrop = null;
let haze = null;
let aurora = null;

export function initScene() {
    const container = document.getElementById('canvas-container');

    scene = new THREE.Scene();
    scene.background = new THREE.Color(0x05070f);
    scene.fog = new THREE.FogExp2(0x05070f, 0.014);

    camera = new THREE.PerspectiveCamera(42, window.innerWidth / window.innerHeight, 0.1, 1000);
    camera.position.set(0, CONFIG.camera.targetY, CONFIG.camera.z);

    renderer = new THREE.WebGLRenderer({
        antialias: true,
        alpha: false,
        powerPreference: 'high-performance',
    });
    renderer.setSize(window.innerWidth, window.innerHeight);
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, CONFIG.pixelRatio));
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.0;
    container.appendChild(renderer.domElement);

    mainGroup = new THREE.Group();
    scene.add(mainGroup);

    setupEnvironment();
    setupLights();
    setupControls();
    setupPostProcessing();
    createBackdrop();
    createHaze();
    createAurora();

    window.addEventListener('resize', onResize);
}

function setupEnvironment() {
    const pmrem = new THREE.PMREMGenerator(renderer);
    scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    pmrem.dispose();
}

let keyLight = null;
let rimLight = null;
let innerLight = null;
let ambient = null;

function setupLights() {
    ambient = new THREE.AmbientLight(0xffffff, 0.45);
    scene.add(ambient);

    // 树心的一盏暖灯，让挂饰有内外层次
    innerLight = new THREE.PointLight(0xffcc88, 40, 30, 2);
    innerLight.position.set(0, 4, 0);
    mainGroup.add(innerLight);

    keyLight = new THREE.SpotLight(0xffddaa, 2600, 200, 0.6, 0.6, 1.6);
    keyLight.position.set(34, 46, 44);
    scene.add(keyLight);

    // 背后偏冷的补光，把树从背景里「切」出来
    rimLight = new THREE.SpotLight(0x88aaff, 1800, 200, 0.8, 0.8, 1.6);
    rimLight.position.set(-38, 24, -40);
    scene.add(rimLight);

    const fill = new THREE.DirectionalLight(0xffffff, 0.5);
    fill.position.set(0, 0, 50);
    scene.add(fill);
}

function setupControls() {
    controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = true;
    controls.dampingFactor = 0.06;
    controls.enablePan = false;
    controls.minDistance = CONFIG.camera.minDistance;
    controls.maxDistance = CONFIG.camera.maxDistance;
    controls.target.set(0, CONFIG.camera.targetY, 0);
    controls.autoRotate = false;

    // 用户拖拽时暂停自转，松手恢复，避免两个旋转叠加导致晕眩
    controls.addEventListener('start', () => { STATE.userControllingCamera = true; });
    controls.addEventListener('end', () => { STATE.userControllingCamera = false; });

    controls.update();
}

function setupPostProcessing() {
    bloomPass = new UnrealBloomPass(
        new THREE.Vector2(window.innerWidth, window.innerHeight),
        CONFIG.bloom.strength,
        CONFIG.bloom.radius,
        CONFIG.bloom.threshold
    );

    composer = new EffectComposer(renderer);
    composer.addPass(new RenderPass(scene, camera));
    composer.addPass(bloomPass);
}

/** 远景星尘：一点点微光，避免树后面是一块死黑。 */
function createBackdrop() {
    const count = 900;
    const positions = new Float32Array(count * 3);
    const phases = new Float32Array(count);

    for (let i = 0; i < count; i++) {
        const r = 90 + Math.random() * 110;
        const theta = Math.random() * Math.PI * 2;
        const phi = Math.acos(2 * Math.random() - 1);
        positions[i * 3] = r * Math.sin(phi) * Math.cos(theta);
        positions[i * 3 + 1] = r * Math.cos(phi) * 0.7;
        positions[i * 3 + 2] = r * Math.sin(phi) * Math.sin(theta);
        phases[i] = Math.random() * Math.PI * 2;
    }

    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geometry.setAttribute('aPhase', new THREE.BufferAttribute(phases, 1));

    const material = new THREE.ShaderMaterial({
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        uniforms: {
            uTime: { value: 0 },
            uColor: { value: new THREE.Color(0xaabbff) },
            uPixelRatio: { value: renderer.getPixelRatio() },
        },
        vertexShader: `
            attribute float aPhase;
            uniform float uTime;
            uniform float uPixelRatio;
            varying float vAlpha;
            void main() {
                vec4 mv = modelViewMatrix * vec4(position, 1.0);
                gl_Position = projectionMatrix * mv;
                float tw = 0.5 + 0.5 * sin(uTime * 0.7 + aPhase);
                gl_PointSize = (1.2 + tw * 1.6) * uPixelRatio;
                vAlpha = 0.15 + 0.45 * tw;
            }
        `,
        fragmentShader: `
            uniform vec3 uColor;
            varying float vAlpha;
            void main() {
                vec2 d = gl_PointCoord - 0.5;
                float r = length(d);
                if (r > 0.5) discard;
                gl_FragColor = vec4(uColor, vAlpha * smoothstep(0.5, 0.0, r));
            }
        `,
    });

    backdrop = new THREE.Points(geometry, material);
    backdrop.frustumCulled = false;
    scene.add(backdrop);
}

/**
 * 树背后一大片柔光。纯黑背景会让树看起来是贴上去的，
 * 垫一层雾才有「树站在光里」的空间感。
 */
function createHaze() {
    const canvas = document.createElement('canvas');
    canvas.width = 256;
    canvas.height = 256;
    const ctx = canvas.getContext('2d');
    const g = ctx.createRadialGradient(128, 128, 0, 128, 128, 128);
    g.addColorStop(0, 'rgba(255,255,255,0.55)');
    g.addColorStop(0.45, 'rgba(255,255,255,0.14)');
    g.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 256, 256);

    const texture = new THREE.CanvasTexture(canvas);
    texture.colorSpace = THREE.SRGBColorSpace;

    haze = new THREE.Mesh(
        new THREE.PlaneGeometry(120, 95),
        new THREE.MeshBasicMaterial({
            map: texture,
            transparent: true,
            opacity: 0.18,
            depthWrite: false,
            blending: THREE.AdditiveBlending,
            toneMapped: false,
        })
    );
    haze.position.set(0, 1, -46);
    scene.add(haze);
}

/**
 * 极光。一整块程序化生成的幕布挂在树后面，
 * 是「氛围感」最省力也最有效的一招 —— 背景一下就不是纯黑了。
 */
function createAurora() {
    const material = new THREE.ShaderMaterial({
        transparent: true,
        depthWrite: false,
        depthTest: false,
        blending: THREE.AdditiveBlending,
        uniforms: {
            uTime: { value: 0 },
            uColorA: { value: new THREE.Color(0x2affc0) },
            uColorB: { value: new THREE.Color(0x2f6bff) },
            uOpacity: { value: 0.34 },
        },
        vertexShader: /* glsl */ `
            varying vec2 vUv;
            void main() {
                vUv = uv;
                gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
            }
        `,
        fragmentShader: /* glsl */ `
            varying vec2 vUv;
            uniform float uTime;
            uniform vec3 uColorA;
            uniform vec3 uColorB;
            uniform float uOpacity;

            float hash(vec2 p) {
                return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453);
            }
            float noise(vec2 p) {
                vec2 i = floor(p);
                vec2 f = fract(p);
                vec2 u = f * f * (3.0 - 2.0 * f);
                return mix(
                    mix(hash(i), hash(i + vec2(1.0, 0.0)), u.x),
                    mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), u.x),
                    u.y
                );
            }
            float fbm(vec2 p) {
                float v = 0.0;
                float a = 0.5;
                for (int i = 0; i < 5; i++) {
                    v += a * noise(p);
                    p *= 2.03;
                    a *= 0.5;
                }
                return v;
            }

            void main() {
                vec2 uv = vUv;

                // 慢慢飘的幕布
                float n = fbm(vec2(uv.x * 3.0 + uTime * 0.02, uv.y * 1.5 - uTime * 0.008));
                float curtain = smoothstep(0.38, 0.86, n);

                // 只出现在天空区域，别糊到树身上
                float mask = smoothstep(0.25, 0.55, uv.y) * (1.0 - smoothstep(0.85, 1.0, uv.y));

                // 竖向细纹，用噪声而不是纯正弦，才不会像条形码
                float stripes = 0.55 + 0.45 * sin(uv.x * 120.0 + fbm(uv * 6.0 + uTime * 0.04) * 14.0);

                vec3 col = mix(uColorA, uColorB, clamp(uv.y * 1.3, 0.0, 1.0));
                gl_FragColor = vec4(col, curtain * mask * stripes * uOpacity);
            }
        `,
    });

    aurora = new THREE.Mesh(new THREE.PlaneGeometry(220, 110), material);
    aurora.position.set(0, 26, -95);
    aurora.frustumCulled = false;
    scene.add(aurora);
}

export function updateBackdrop(dt, elapsed) {
    if (!backdrop) return;
    backdrop.material.uniforms.uTime.value = elapsed;
    backdrop.rotation.y += dt * 0.008;
    if (aurora) aurora.material.uniforms.uTime.value = elapsed;
}

/** 换色时同步背景、雾、灯光 —— 否则树变了色，环境还停在上一套配色。 */
export function refreshSceneTheme() {
    const palette = getTheme();
    if (!palette || !scene) return;

    scene.background.copy(palette.bg);
    scene.fog.color.copy(palette.fog);

    if (ambient) ambient.color.copy(palette.core).lerp(new THREE.Color(0xffffff), 0.6);
    if (keyLight) keyLight.color.copy(palette.core).lerp(palette.bright, 0.3);
    if (rimLight) rimLight.color.copy(palette.accent).lerp(new THREE.Color(0x6688ff), 0.45);
    if (innerLight) innerLight.color.copy(palette.core);

    if (backdrop) backdrop.material.uniforms.uColor.value.copy(palette.core).lerp(palette.bright, 0.2);
    if (haze) haze.material.color.copy(palette.core).lerp(palette.deep, 0.35);

    if (aurora) {
        // 极光固定用冷色（青→蓝），不跟树的主色走：
        // 换成暖色系时，「绿松石色的天」和「金色的树」才是最好看的对比
        aurora.material.uniforms.uColorA.value.setHex(0x2affc0);
        aurora.material.uniforms.uColorB.value.setHex(0x2f6bff);
    }
}

function onResize() {
    camera.aspect = window.innerWidth / window.innerHeight;
    camera.updateProjectionMatrix();
    renderer.setSize(window.innerWidth, window.innerHeight);
    composer.setSize(window.innerWidth, window.innerHeight);
    if (bloomPass) bloomPass.resolution.set(window.innerWidth, window.innerHeight);
}
