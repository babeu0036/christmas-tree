/**
 * 全局配置与运行时状态。
 *
 * 想调效果基本只改这一个文件就够：颜色在 theme.js，这里管数量、尺寸和镜头。
 */

export const CONFIG = {
    tree: {
        height: 26,
        radius: 8.0,
        /**
         * 轮廓上的「枝叶层数」。
         * 纯圆锥看起来像个冰淇淋筒，加一点正弦起伏才有分层的松枝感。
         */
        tiers: 7,
        tierDepth: 0.07,
        /** 外圈枝条向下垂的幅度，越大越像真树。 */
        droop: 0.55,
        /** 顺着树身缠绕的彩灯串，占全部颗粒的比例。 */
        garlandRatio: 0.07,
        garlandTurns: 3.4,
    },

    /**
     * 颗粒数量按设备能力分档。
     *
     * 树身是 GPU 上的点精灵（一个 draw call，几万颗粒子也不吃 JS），
     * 真正的 JS 开销只在挂饰的实例矩阵上，所以这里给的数比原版大得多：
     * 原版 1500 个实体装饰物撑不起「饱满」，现在 5 万 + 900。
     */
    quality: {
        high:   { body: 52000, ornaments: 900, snow: 1500, pixelRatio: 2 },
        medium: { body: 30000, ornaments: 600, snow: 900,  pixelRatio: 1.5 },
        low:    { body: 15000, ornaments: 320, snow: 450,  pixelRatio: 1.2 },
    },

    photos: {
        maxCount: 60,      // 上限：太多照片会糊成一圈，也吃显存
        loops: 3,          // 照片沿树身螺旋绕几圈
        placeholderCount: 5,
    },

    camera: {
        z: 52,
        minDistance: 16,
        maxDistance: 130,
        targetY: 2,
    },

    bloom: {
        strength: 0.45,
        radius: 0.55,
        threshold: 0.62,
    },

    /** 生长动画：多少秒长成一棵树。 */
    growDuration: 3.2,

    /**
     * 看照片：捏合之后照片直接怼到镜头前。
     * fill 是画面高度被照片占掉的比例，0.62 大概占六成。
     */
    focus: {
        distance: 15,
        fill: 0.52,
        enterSpeed: 9,
        exitSpeed: 3,
    },

    /** 树周围的光环、环绕光点、地面光晕、漂浮光斑 */
    decor: {
        rings: 3,
        sparksPerRing: 80,
        orbs: 40,
        baseGlow: 15,
    },

    gestures: {
        // 进入阈值和退出阈值分开，避免在临界值附近疯狂抖动
        fistEnter: 1.45,
        fistExit: 1.62,
        openEnter: 1.78,
        openExit: 1.6,
        pinchEnter: 0.3,
        pinchExit: 0.5,
        /** 捏着不放时，每隔多少毫秒换下一张 */
        holdCycleMs: 900,
        minHandSize: 0.02,
    },
};

/** 运行时状态，模块之间共享读写。 */
export const STATE = {
    /** SETUP 还没生成 | GROW 生长中 | TREE 成树 | SCATTER 散开 | FOCUS 看照片 */
    phase: 'SETUP',
    grow: 0,      // 0→1 的生成进度
    scatter: 0,   // 0→1 的散开程度
    focusTarget: null,
    hand: { detected: false, x: 0, y: 0 },
    rotation: { x: 0, y: 0 },
    userControllingCamera: false,
};

/**
 * 按设备能力挑一档画质，并把结果写回 CONFIG。
 * 想强制某一档可以加 URL 参数：?quality=high|medium|low
 */
export function applyQuality() {
    const forced = new URLSearchParams(location.search).get('quality');
    const valid = forced !== null && Object.prototype.hasOwnProperty.call(CONFIG.quality, forced);
    const tier = valid ? forced : detectTier();

    const q = CONFIG.quality[tier];
    CONFIG.activeQuality = tier;
    CONFIG.counts = { body: q.body, ornaments: q.ornaments, snow: q.snow };
    CONFIG.pixelRatio = q.pixelRatio;

    return tier;
}

function detectTier() {
    const isTouch = window.matchMedia?.('(pointer: coarse)').matches;
    const cores = navigator.hardwareConcurrency || 4;
    const narrow = Math.min(window.innerWidth, window.innerHeight) < 500;

    if (isTouch && (narrow || cores <= 4)) return 'low';
    if (isTouch || cores <= 4) return 'medium';
    return 'high';
}
