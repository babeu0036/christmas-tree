/**
 * 挂饰：树身上的小球、礼盒。
 *
 * 树体是点精灵，纯靠发光颗粒撑轮廓；光靠点会显得"薄"，
 * 掺一些有厚度、会反光的实体挂饰，树才有前后遮挡和金属质感。
 * 全部走 InstancedMesh，几百个挂饰只占 3 个 draw call。
 */
import * as THREE from 'three';
import { CONFIG, STATE } from './config.js';
import { mainGroup } from './scene.js';
import { getTheme, onThemeChange } from './theme.js';
import { smoothstep } from './utils.js';

const KINDS = [
    { type: 'gold',   weight: 0.62 },
    { type: 'accent', weight: 0.16 },
    { type: 'box',    weight: 0.22 },
];

const _dummy = new THREE.Object3D();
const _color = new THREE.Color();

let meshes = [];
let items = [];
let goldMat = null;
let accentMat = null;
let boxMat = null;

export function buildOrnaments() {
    const total = CONFIG.counts.ornaments;
    if (!total) return;

    goldMat = new THREE.MeshStandardMaterial({
        color: 0xffcc66, metalness: 1, roughness: 0.12,
        emissive: 0x553300, emissiveIntensity: 0.6,
        envMapIntensity: 2.2,
    });
    accentMat = new THREE.MeshPhysicalMaterial({
        color: 0xff6688, metalness: 0.4, roughness: 0.15,
        clearcoat: 1, clearcoatRoughness: 0.05,
        emissive: 0x330011, emissiveIntensity: 0.8,
        envMapIntensity: 1.6,
    });
    boxMat = new THREE.MeshStandardMaterial({
        color: 0xffaa55, metalness: 0.85, roughness: 0.3,
        emissive: 0x221100, emissiveIntensity: 0.5,
        envMapIntensity: 1.4,
    });

    const sphereGeo = new THREE.SphereGeometry(0.42, 12, 12);
    const boxGeo = new THREE.BoxGeometry(0.55, 0.55, 0.55);

    const counts = rollKinds(total);

    const spec = {
        gold: { geo: sphereGeo, mat: goldMat },
        accent: { geo: sphereGeo, mat: accentMat },
        box: { geo: boxGeo, mat: boxMat },
    };

    KINDS.forEach((kind, k) => {
        const n = counts[k];
        if (!n) return;

        const mesh = new THREE.InstancedMesh(spec[kind.type].geo, spec[kind.type].mat, n);
        mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
        mesh.frustumCulled = false;
        mainGroup.add(mesh);
        meshes.push(mesh);

        for (let i = 0; i < n; i++) {
            items.push(createItem(mesh, i, kind.type));
        }
    });

    applyOrnamentColors(getTheme());
    onThemeChange(applyOrnamentColors);
}

function rollKinds(total) {
    const counts = new Array(KINDS.length).fill(0);
    for (let i = 0; i < total; i++) {
        let r = Math.random();
        let k = 0;
        while (k < KINDS.length - 1 && (r -= KINDS[k].weight) >= 0) k++;
        counts[k]++;
    }
    return counts;
}

function createItem(mesh, index, type) {
    const H = CONFIG.tree.height;

    // 挂饰贴在树的外表面，比树体稍稍靠里，看起来是「挂在枝条上」
    const t = Math.pow(Math.random(), 0.85);
    const rMax = radiusAt(t) * 0.94;
    const a = Math.random() * Math.PI * 2;
    const r = rMax * (0.86 + Math.random() * 0.14);

    const droop = CONFIG.tree.droop * 0.5 * (1 - t) * Math.random();
    const treePos = new THREE.Vector3(
        Math.cos(a) * r,
        t * H - H / 2 - droop,
        Math.sin(a) * r
    );

    const scatterPos = new THREE.Vector3()
        .setFromSphericalCoords(
            22 + Math.random() * 24,
            Math.acos(2 * Math.random() - 1),
            Math.random() * Math.PI * 2
        );

    const baseScale = type === 'box' ? 0.55 + Math.random() * 0.5 : 0.45 + Math.random() * 0.55;

    return {
        mesh, index, type, treePos, scatterPos, baseScale,
        delay: Math.random() * 0.55,
        spin: new THREE.Vector3(
            (Math.random() - 0.5) * 2.2,
            (Math.random() - 0.5) * 2.2,
            (Math.random() - 0.5) * 2.2
        ),
        rot: new THREE.Euler(
            Math.random() * Math.PI * 2,
            Math.random() * Math.PI * 2,
            Math.random() * Math.PI * 2
        ),
        phase: Math.random() * Math.PI * 2,
    };
}

function radiusAt(t) {
    const { radius, tiers, tierDepth } = CONFIG.tree;
    const taper = Math.pow(Math.max(1 - t, 0), 1.15);
    const wave = 1 + tierDepth * Math.sin(t * Math.PI * 2 * tiers - Math.PI / 2);
    const base = 0.86 + 0.14 * Math.min(t / 0.12, 1);
    return radius * taper * wave * base;
}

export function updateOrnaments(dt, elapsed) {
    if (!items.length) return;

    for (const item of items) {
        const grow = smoothstep(item.delay, item.delay + 0.45, STATE.grow);

        // 先按生长进度从散开位置收拢，再按散开程度往外推
        const gx = THREE.MathUtils.lerp(item.scatterPos.x, item.treePos.x, grow);
        const gy = THREE.MathUtils.lerp(item.scatterPos.y, item.treePos.y, grow);
        const gz = THREE.MathUtils.lerp(item.scatterPos.z, item.treePos.z, grow);

        const x = THREE.MathUtils.lerp(gx, item.scatterPos.x, STATE.scatter);
        const y = THREE.MathUtils.lerp(gy, item.scatterPos.y, STATE.scatter);
        const z = THREE.MathUtils.lerp(gz, item.scatterPos.z, STATE.scatter);

        item.rot.x += item.spin.x * dt * (0.25 + STATE.scatter * 2);
        item.rot.y += item.spin.y * dt * (0.25 + STATE.scatter * 2);
        item.rot.z += item.spin.z * dt * (0.25 + STATE.scatter * 2);

        // 散开时挂饰缩小：它们本来就近，放大只会糊住整个画面
        const scale = item.baseScale * grow * (1 - 0.45 * STATE.scatter);

        _dummy.position.set(x, y, z);
        _dummy.rotation.copy(item.rot);
        _dummy.scale.setScalar(scale);
        _dummy.updateMatrix();
        item.mesh.setMatrixAt(item.index, _dummy.matrix);
    }

    for (const m of meshes) m.instanceMatrix.needsUpdate = true;

    // 金属挂饰的微弱呼吸，避免整棵树像静帧
    if (goldMat) goldMat.emissiveIntensity = 0.5 + 0.15 * Math.sin(elapsed * 1.4);
    if (accentMat) accentMat.emissiveIntensity = 0.65 + 0.2 * Math.sin(elapsed * 1.1 + 1.7);
}

function applyOrnamentColors(palette) {
    if (!palette) return;
    _color.copy(palette.core).lerp(palette.bright, 0.25);
    if (goldMat) {
        goldMat.color.copy(_color);
        goldMat.emissive.copy(palette.core).multiplyScalar(0.25);
    }
    if (accentMat) {
        accentMat.color.copy(palette.accent);
        accentMat.emissive.copy(palette.accent).multiplyScalar(0.2);
    }
    if (boxMat) {
        boxMat.color.copy(palette.core).lerp(palette.accent, 0.35);
        boxMat.emissive.copy(palette.core).multiplyScalar(0.18);
    }
}
