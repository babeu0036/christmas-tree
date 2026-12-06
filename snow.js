/**
 * 飘雪。挂在 scene 而不是 mainGroup 上，所以树自转时雪不会跟着转。
 */
import * as THREE from 'three';
import { CONFIG } from './config.js';
import { scene, clock } from './scene.js';

const AREA = { x: 110, y: 70, z: 70 };
const RESET_BELOW = -34;
const RESET_TO = 34;

let system = null;
let fallSpeeds = null;
let swayAmounts = null;

export function createSnow() {
    const count = CONFIG.counts.snow;
    const positions = new Float32Array(count * 3);
    const sizes = new Float32Array(count);
    fallSpeeds = new Float32Array(count);
    swayAmounts = new Float32Array(count);

    for (let i = 0; i < count; i++) {
        positions[i * 3] = THREE.MathUtils.randFloatSpread(AREA.x);
        positions[i * 3 + 1] = THREE.MathUtils.randFloatSpread(AREA.y);
        positions[i * 3 + 2] = THREE.MathUtils.randFloatSpread(AREA.z);

        sizes[i] = 0.4 + Math.random() * 0.9;
        fallSpeeds[i] = 4 + Math.random() * 9;
        swayAmounts[i] = 0.2 + Math.random() * 0.8;
    }

    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geometry.setAttribute('aSize', new THREE.BufferAttribute(sizes, 1));

    const material = new THREE.ShaderMaterial({
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        uniforms: {
            uPixelRatio: { value: Math.min(window.devicePixelRatio, CONFIG.pixelRatio) },
        },
        vertexShader: /* glsl */ `
            attribute float aSize;
            uniform float uPixelRatio;
            varying float vFade;
            void main() {
                vec4 mv = modelViewMatrix * vec4(position, 1.0);
                gl_Position = projectionMatrix * mv;
                gl_PointSize = clamp(aSize * uPixelRatio * (200.0 / max(-mv.z, 1.0)), 1.0, 12.0);
                vFade = 0.55;
            }
        `,
        fragmentShader: /* glsl */ `
            varying float vFade;
            void main() {
                vec2 d = gl_PointCoord - 0.5;
                float r = length(d);
                if (r > 0.5) discard;
                float a = smoothstep(0.5, 0.0, r);
                gl_FragColor = vec4(0.85, 0.92, 1.0, a * vFade);
            }
        `,
    });

    system = new THREE.Points(geometry, material);
    system.frustumCulled = false;
    scene.add(system);
}

export function updateSnow(dt) {
    if (!system) return;

    const positions = system.geometry.attributes.position.array;
    const t = clock.elapsedTime;

    for (let i = 0; i < CONFIG.counts.snow; i++) {
        positions[i * 3 + 1] -= fallSpeeds[i] * dt;
        positions[i * 3] += Math.sin(t * 1.8 + i) * swayAmounts[i] * dt;

        if (positions[i * 3 + 1] < RESET_BELOW) {
            positions[i * 3] = THREE.MathUtils.randFloatSpread(AREA.x);
            positions[i * 3 + 1] = RESET_TO;
            positions[i * 3 + 2] = THREE.MathUtils.randFloatSpread(AREA.z);
        }
    }

    system.geometry.attributes.position.needsUpdate = true;
}
