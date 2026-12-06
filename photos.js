/**
 * 照片：读取用户选的图、做成拍立得、沿树身螺旋挂上去。
 *
 * 读图统一走 createImageBitmap + canvas 缩放：手机原图动辄 4000px，
 * 直接丢进显存 60 张能把低端机顶爆。这里长边压到 640px，肉眼看不出区别。
 */
import * as THREE from 'three';
import { CONFIG, STATE } from './config.js';
import { mainGroup, camera } from './scene.js';
import { getTheme, onThemeChange } from './theme.js';
import { createPlaceholderTexture, damp, smoothstep } from './utils.js';

const MAX_EDGE = 640;

/**
 * 黄金角：只按高度算角度会退化 —— 照片数正好是圈数的整数倍时，
 * 每张相差整圈，所有照片会叠在同一条竖线上。
 */
const GOLDEN_ANGLE = Math.PI * (3 - Math.sqrt(5));

const photoGroup = new THREE.Group();
const items = [];
/** 看到第几张。独立的游标，退出看照片时不清零，下次捏合接着往后翻 */
let focusIndex = -1;

const FRAME_MAT = new THREE.MeshStandardMaterial({
    color: 0xffcc66,
    metalness: 0.85,
    roughness: 0.18,
    emissive: 0x221100,
    emissiveIntensity: 1,
    envMapIntensity: 2,
});

/** 待挂上树的纹理（用户还没点「生成」时先攒着） */
let pendingTextures = [];

const _invMatrix = new THREE.Matrix4();
const _target = new THREE.Vector3();
const _dir = new THREE.Vector3();
const _focusLocal = new THREE.Vector3();

export function initPhotos() {
    mainGroup.add(photoGroup);
    // 相框用「点缀色」，柔光用「光环色」，和整棵树保持同一套配色
    onThemeChange((p) => {
        FRAME_MAT.color.copy(p.accent).lerp(p.bright, 0.35);
        for (const mat of glowMaterials) mat.color.copy(p.core);
    });
}

/** 每张照片背后柔光的材质，换色时要一起改 */
const glowMaterials = [];

/**
 * 把用户选的文件解码成纹理。
 * @returns {Promise<Array<{thumb: string, name: string}>>} 供界面显示缩略图
 */
export async function loadFiles(files) {
    const room = CONFIG.photos.maxCount - pendingTextures.length - items.length;
    if (room <= 0) return [];

    const list = files.filter((f) => f && f.type && f.type.startsWith('image/')).slice(0, room);
    const thumbs = [];

    for (const file of list) {
        const texture = await decodeFile(file);
        if (!texture) continue;
        pendingTextures.push(texture);
        thumbs.push({ thumb: texture.userData.thumb || '', name: file.name });
    }

    return thumbs;
}

async function decodeFile(file) {
    try {
        const bitmap = await createImageBitmap(file);
        const { canvas, thumb } = drawToCanvas(bitmap);
        bitmap.close?.();

        const texture = new THREE.CanvasTexture(canvas);
        texture.colorSpace = THREE.SRGBColorSpace;
        texture.anisotropy = 4;
        texture.userData.thumb = thumb;
        texture.userData.aspect = canvas.width / canvas.height;
        return texture;
    } catch (err) {
        // Safari 老版本 / HEIC 之类解不出来，跳过这一张就行
        console.warn('[tree] 无法解码这张图片：', file.name, err);
        return null;
    }
}

/** 等比缩到 MAX_EDGE 以内，顺便生成 240px 的缩略图给界面用。 */
function drawToCanvas(bitmap) {
    const scale = Math.min(1, MAX_EDGE / Math.max(bitmap.width, bitmap.height));
    const w = Math.max(1, Math.round(bitmap.width * scale));
    const h = Math.max(1, Math.round(bitmap.height * scale));

    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    canvas.getContext('2d').drawImage(bitmap, 0, 0, w, h);

    const thumbScale = Math.min(1, 240 / Math.max(w, h));
    const tc = document.createElement('canvas');
    tc.width = Math.max(1, Math.round(w * thumbScale));
    tc.height = Math.max(1, Math.round(h * thumbScale));
    tc.getContext('2d').drawImage(canvas, 0, 0, tc.width, tc.height);

    return { canvas, thumb: tc.toDataURL('image/jpeg', 0.75) };
}

/** 用户没选照片时，用本地生成的占位图兜底。 */
export function usePlaceholders() {
    if (pendingTextures.length) return;
    for (let i = 0; i < CONFIG.photos.placeholderCount; i++) {
        const tex = createPlaceholderTexture(i);
        tex.userData.aspect = 1;
        pendingTextures.push(tex);
    }
}

/**
 * 把攒着的纹理真正挂到树上。
 * @param {boolean} withPlaceholders 一张都没有时是否挂占位图（生成时 true，后续补照片时 false）
 */
export function buildPhotos(withPlaceholders = true) {
    if (withPlaceholders) usePlaceholders();

    for (const texture of pendingTextures) {
        addPhoto(texture);
    }
    pendingTextures = [];
    updatePhotoLayout();
}

/** 散开位置：绕在树的后方，别飞到镜头脸上。 */
function scatterPoint() {
    const r = 30 + Math.random() * 14;
    const theta = Math.random() * Math.PI * 2;
    const phi = Math.acos(2 * Math.random() - 1);
    const p = new THREE.Vector3(
        r * Math.sin(phi) * Math.cos(theta),
        r * Math.cos(phi) * 0.8,
        r * Math.sin(phi) * Math.sin(theta)
    );
    p.z = -Math.abs(p.z) - 4;
    return p;
}

/** 中间亮、边缘透明的圆形贴图，用作照片背后的光晕 */
const GLOW_TEXTURE = (() => {
    const size = 128;
    const canvas = document.createElement('canvas');
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext('2d');
    const g = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
    g.addColorStop(0, 'rgba(255,255,255,0.9)');
    g.addColorStop(0.4, 'rgba(255,255,255,0.28)');
    g.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, size, size);
    const texture = new THREE.CanvasTexture(canvas);
    texture.colorSpace = THREE.SRGBColorSpace;
    return texture;
})();

function addPhoto(texture) {
    const aspect = texture.userData.aspect || (texture.image ? texture.image.width / texture.image.height : 1);

    const longSide = 2.05;
    const w = aspect >= 1 ? longSide : longSide * aspect;
    const h = aspect >= 1 ? longSide / aspect : longSide;

    // 拍立得白边：照片外面套一圈细框
    const frame = new THREE.Mesh(
        new THREE.BoxGeometry(w + 0.1, (h + 0.1) * 1.16, 0.045),
        FRAME_MAT
    );
    // 白边不是均匀的，下沿留宽一点才像拍立得
    frame.position.y = -0.03;

    const photo = new THREE.Mesh(
        new THREE.PlaneGeometry(w, h),
        new THREE.MeshBasicMaterial({ map: texture, side: THREE.DoubleSide, toneMapped: false })
    );
    photo.position.set(0, 0.02, 0.032);

    // 背后的柔光：只有在看照片时才亮起来。比照片大一圈，边缘才露得出来
    const glow = new THREE.Mesh(
        new THREE.PlaneGeometry(w * 2.6, h * 2.6),
        new THREE.MeshBasicMaterial({
            map: GLOW_TEXTURE,
            transparent: true,
            opacity: 0,
            depthWrite: false,
            blending: THREE.AdditiveBlending,
            toneMapped: false,
        })
    );
    glow.position.z = -0.08;
    glow.material.color.copy(getTheme().core);
    glowMaterials.push(glow.material);

    const group = new THREE.Group();
    group.add(glow, frame, photo);
    photoGroup.add(group);

    items.push({
        group,
        glow,
        texture,
        width: w,
        height: h,
        posTree: new THREE.Vector3(),
        posScatter: scatterPoint(),
        baseScale: 1.0,
        delay: Math.random() * 0.3,
        phase: Math.random() * Math.PI * 2,
    });
}

export function updatePhotoLayout() {
    if (!items.length) return;

    const H = CONFIG.tree.height;
    const span = H * 0.86;
    const stepY = span / items.length;

    items.forEach((item, i) => {
        const y = -span / 2 + stepY * i + stepY / 2;
        const t = (y + H / 2) / H;

        // 比树体轮廓再往外一点，照片浮在枝叶外面，不会被颗粒挡住
        const r = Math.max(CONFIG.tree.radius * (1 - t), 1.0) + 1.6;
        const angle = t * Math.PI * 2 * CONFIG.photos.loops + i * GOLDEN_ANGLE;

        item.posTree.set(Math.cos(angle) * r, y, Math.sin(angle) * r);
    });
}

/** 看照片时，照片该占画面多大 —— 按相机 FOV 和距离算，缩放窗口也始终一样大 */
function focusScaleFor(item) {
    const fov = (camera.fov * Math.PI) / 180;
    const viewHeight = 2 * CONFIG.focus.distance * Math.tan(fov / 2);
    const frameHeight = item.height * 1.16;
    return (viewHeight * CONFIG.focus.fill) / Math.max(frameHeight, 0.01);
}

export function updatePhotos(dt, elapsed) {
    if (!items.length) return;

    const focus = STATE.focus;
    const target = STATE.focusTarget;
    const focused = focus > 0.001 && target;

    // 看照片时，照片该待在镜头正前方。用世界坐标算，再转回 mainGroup 的局部坐标
    let focusPos = null;
    if (focused) {
        camera.getWorldDirection(_dir);
        _target.copy(camera.position).addScaledVector(_dir, CONFIG.focus.distance);
        _invMatrix.copy(mainGroup.matrixWorld).invert();
        focusPos = _focusLocal.copy(_target).applyMatrix4(_invMatrix);
    }

    for (const item of items) {
        const appear = smoothstep(item.delay + 0.35, item.delay + 0.8, STATE.grow);
        const isTarget = focused && target === item.group;

        // 树上的位置（散开时往星云漂）
        const bx = THREE.MathUtils.lerp(item.posTree.x, item.posScatter.x, STATE.scatter);
        const by = THREE.MathUtils.lerp(item.posTree.y, item.posScatter.y, STATE.scatter);
        const bz = THREE.MathUtils.lerp(item.posTree.z, item.posScatter.z, STATE.scatter);

        let tx = bx;
        let ty = by;
        let tz = bz;

        if (isTarget) {
            // 只这一张往镜头前推，推的程度完全由 focus 控制
            tx = THREE.MathUtils.lerp(bx, focusPos.x, focus);
            ty = THREE.MathUtils.lerp(by, focusPos.y, focus);
            tz = THREE.MathUtils.lerp(bz, focusPos.z, focus);
        }

        const k = damp(12, dt);
        item.group.position.x += (tx - item.group.position.x) * k;
        item.group.position.y += (ty - item.group.position.y) * k;
        item.group.position.z += (tz - item.group.position.z) * k;

        // 始终朝向镜头
        item.group.lookAt(camera.position);
        if (!isTarget) {
            item.group.rotateZ(Math.sin(elapsed * 0.5 + item.phase) * 0.05);
        }

        const baseScale = item.baseScale * appear * (1 - 0.35 * STATE.scatter);
        // 看照片时：被选中的放大到占满，其余缩下去让路（只留一张，不闪烁）
        const scale = isTarget
            ? THREE.MathUtils.lerp(baseScale, focusScaleFor(item), focus)
            : baseScale * (1 - 0.62 * focus);

        item.group.scale.setScalar(Math.max(scale, 0.001));

        const glowTarget = isTarget ? 0.3 * focus : 0;
        const gm = item.glow.material;
        gm.opacity += (glowTarget - gm.opacity) * damp(14, dt);

        item.group.visible = appear > 0.001;
    }
}

/** 随机挑一张（没有照片时返回 null）。 */
export function pickPhotoTarget() {
    if (!items.length) return null;
    return items[Math.floor(Math.random() * items.length)].group;
}

/**
 * 看下一张照片；已经处于看照片状态时就是往后翻。
 * 捏合手势和键盘 F 都走这里。
 *
 * 用一个独立的游标记录看到第几张 —— 之前是拿 focusTarget 反查下标，
 * 但退出看照片时 focusTarget 会被清空，反查永远是 -1，
 * 于是每次捏合都从第一张重新开始，看起来就是「一直同一张」。
 */
export function cycleFocus() {
    if (!items.length) return null;

    focusIndex = (focusIndex + 1) % items.length;
    const next = items[focusIndex];

    STATE.phase = 'FOCUS';
    STATE.focusTarget = next.group;
    return next.group;
}

/** 当前是第几张（从 1 开始），给界面显示用 */
export function focusProgress() {
    if (focusIndex < 0 || !items.length) return { index: 0, total: items.length };
    return { index: focusIndex + 1, total: items.length };
}

export function photoCount() {
    return items.length;
}

export function pendingCount() {
    return pendingTextures.length;
}

/** 重新定制时清空，释放显存。 */
export function resetPhotos() {
    for (const item of items) {
        item.texture.dispose();
        item.group.traverse((o) => {
            if (o.isMesh) {
                o.geometry.dispose();
                if (o.material !== FRAME_MAT) o.material.dispose();
            }
        });
        photoGroup.remove(item.group);
    }
    items.length = 0;
    focusIndex = -1;

    for (const tex of pendingTextures) tex.dispose();
    pendingTextures = [];
}

export { photoGroup };
