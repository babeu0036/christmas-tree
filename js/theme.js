/**
 * 配色系统：三个颜色自由组合。
 *
 *   primary  树身主色（决定整棵树的色相、暗部、背景）
 *   accent   点缀色（挂饰、零星闪光）
 *   glow     光环 / 星星 / 雪花的亮色
 *
 * 只给主色也能用：点缀色和光环色会从主色自动推出来，不会出现「树变了但背景还是蓝的」。
 *
 * 注意 setHSL / getHSL 都显式传了 SRGBColorSpace：three 默认在 LinearSRGB
 * 工作空间里做这件事，同样写 0.035 的亮度，转回屏幕色会亮成 0.2。
 */
import * as THREE from 'three';

const SRGB = THREE.SRGBColorSpace;

/** 几套现成的起点配色，用户随时可以只改其中一个 */
export const PRESETS = [
    { id: 'champagne', name: '香槟金', primary: '#ffcc55', accent: '#ff6b4a', glow: '#fff1c9' },
    { id: 'ice',       name: '冰川蓝', primary: '#79d5ff', accent: '#ff8f7a', glow: '#e6f7ff' },
    { id: 'rose',      name: '玫瑰粉', primary: '#ff7fa8', accent: '#8ef0c9', glow: '#ffe3ee' },
    { id: 'jade',      name: '翡翠绿', primary: '#57efa4', accent: '#ffd166', glow: '#dcfff0' },
    { id: 'violet',    name: '紫罗兰', primary: '#b98cff', accent: '#ffd166', glow: '#f0e2ff' },
    { id: 'ember',     name: '暖橘红', primary: '#ff8a5b', accent: '#6ee7ff', glow: '#ffe6d1' },
];

// 兼容旧名字
export const THEMES = PRESETS;

let current = null;
const listeners = new Set();
const _hsl = { h: 0, s: 0, l: 0 };

/**
 * @param {{primary: string, accent?: string, glow?: string}|string} input
 */
export function buildPalette(input) {
    const spec = typeof input === 'object' && input !== null
        ? { primary: input.primary ?? input.base ?? '#ffcc55', accent: input.accent, glow: input.glow }
        : { primary: input };

    const base = new THREE.Color(spec.primary);
    base.getHSL(_hsl, SRGB);

    const h = _hsl.h;
    const s = Math.max(_hsl.s, 0.55);
    const l = _hsl.l;

    // 亮部：树身外圈。亮度和饱和度都有下限，否则用户选个灰黑色整棵树会黑掉
    const core = new THREE.Color().setHSL(h, Math.min(1, s * 0.95), Math.max(l, 0.62), SRGB);
    // 暗部：树心、背光面
    const deep = new THREE.Color().setHSL((h + 0.02) % 1, Math.min(1, s * 0.85), Math.max(0.14, l * 0.45), SRGB);
    // 白芯
    const bright = new THREE.Color().setHSL(h, Math.min(1, s * 0.7), 0.92, SRGB);

    // 点缀色：没给就用色环对面偏一点
    const accent = spec.accent
        ? new THREE.Color(spec.accent)
        : new THREE.Color().setHSL((h + 0.47) % 1, 0.78, 0.62, SRGB);

    // 光环 / 星星：没给就用主色提亮
    const star = spec.glow
        ? new THREE.Color(spec.glow)
        : new THREE.Color().setHSL((h + 0.03) % 1, Math.min(1, s), 0.84, SRGB);

    const bg = new THREE.Color().setHSL(h, 0.6, 0.028, SRGB);
    const fog = new THREE.Color().setHSL(h, 0.55, 0.04, SRGB);

    return {
        spec: {
            primary: hex(spec.primary),
            accent: hex(accent),
            glow: hex(star),
        },
        base, core, deep, bright, accent, star, bg, fog,
        coreCss: hex(core),
        deepCss: hex(deep),
        accentCss: hex(accent),
        starCss: hex(star),
        bgCss: hex(bg),
        // 兼容旧字段
        input: hex(spec.primary),
    };
}

function hex(color) {
    return `#${new THREE.Color(color).getHexString(SRGB).toUpperCase()}`;
}

/**
 * 设置配色。传字符串时只换主色，点缀和光环会重新推导。
 * @param {string|{primary:string, accent?:string, glow?:string}} input
 */
export function setTheme(input) {
    current = buildPalette(input);
    for (const fn of listeners) fn(current);
    return current;
}

/** 只改其中一个颜色，其余保持不变 */
export function patchTheme(part) {
    const spec = { ...(current?.spec || {}), ...part };
    return setTheme(spec);
}

export function getTheme() {
    return current;
}

export function onThemeChange(fn) {
    listeners.add(fn);
    return () => listeners.delete(fn);
}

/** 随机一套还算协调的配色：主色随机，点缀取对比色，光环取浅色。 */
export function randomSpec() {
    const h = Math.random();
    const complement = Math.random() < 0.45 ? (h + 0.5) % 1 : (h + 0.08 + Math.random() * 0.15) % 1;

    const primary = new THREE.Color().setHSL(h, 0.75 + Math.random() * 0.2, 0.6 + Math.random() * 0.12, SRGB);
    const accent = new THREE.Color().setHSL(complement, 0.8, 0.62, SRGB);
    const glow = new THREE.Color().setHSL(Math.random() < 0.5 ? h : complement, 0.6, 0.86, SRGB);

    return { primary: hex(primary), accent: hex(accent), glow: hex(glow) };
}
