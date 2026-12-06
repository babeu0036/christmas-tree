/**
 * 全局配置与运行时状态。
 *
 * 想调效果基本只改这一个文件就够：颜色在 theme.js，这里管数量、尺寸和镜头。
 */

export const CONFIG = {
    tree: {
        height: 27,
        radius: 6.8,
        /**
         * 分层数。每层是一片下垂的松枝裙摆，层与层之间半径会「跳」一下，
         * 这样轮廓才有台阶感 —— 纯圆锥看着就是一坨，不像树。
         */
        tiers: 6,
        tierDepth: 0.1,
        /** 外圈枝条向下垂的幅度，越大越像真树。 */
        droop: 0.42,
        /** 每层边缘的枝条尖，占比 */
        tipsRatio: 0.08,
        /** 贴着树身缠绕的彩灯串，占全部颗粒的比例。 */
        garlandRatio: 0.05,
        garlandTurns: 3.2,
    },

    /**
     * 颗粒数量按设备能力分档。
     *
     * 树身是 GPU 上的点精灵（一个 draw call，几万颗粒子也不吃 JS），
     * 真正的 JS 开销只在挂饰的实例矩阵上，所以这里给的数比原版大得多：
     * 原版 1500 个实体装饰物撑不起「饱满」，现在 5 万 + 900。
     */
    quality: {
        high:   { body: 64000, ornaments: 900, snow: 1500, pixelRatio: 2 },
        medium: { body: 36000, ornaments: 600, snow: 900,  pixelRatio: 1.5 },
        low:    { body: 18000, ornaments: 320, snow: 450,  pixelRatio: 1.2 },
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
        strength: 0.5,
        radius: 0.62,
        threshold: 0.6,
    },

    /** 生长动画：多少秒长成一棵树。 */
    growDuration: 3.2,

    /**
     * 看照片：捏合之后照片直接怼到镜头前。
     * fill 是画面高度被照片占掉的比例。
     */
    focus: {
        distance: 15,
        fill: 0.5,
        /** 进入 / 退出用的平滑系数，越大越快；两个要拉开差距才看得出「切换」 */
        enterSpeed: 16,
        exitSpeed: 9,
    },

    /** 树周围的光环、环绕光点、地面光晕、漂浮光斑 */
    decor: {
        rings: 3,
        sparksPerRing: 80,
        orbs: 40,
        baseGlow: 15,
    },

    gestures: {
        /**
         * 三种手势是互斥的，判定顺序：捏合 → 握拳 → 张开。
         * 捏合看「拇指和食指的距离」，握拳/张开看「有几根手指伸直」，
         * 两套标准互不干扰，所以握拳不会再被误判成捏合。
         */
        pinchEnter: 0.32,
        pinchExit: 0.52,
        /** 松手之后冷静一下，防止同一只手立刻又被判成捏合 */
        releaseCooldownMs: 320,
        minHandSize: 0.02,
    },
};

/** 运行时状态，模块之间共享读写。 */
export const STATE = {
    /** SETUP 还没生成 | GROW 生长中 | TREE 成树 | SCATTER 散开 | FOCUS 看照片 */
    phase: 'SETUP',
    grow: 0,      // 0→1 的生成进度
    scatter: 0,   // 0→1 的散开程度
    /** 0→1 的「看照片」程度。照片位移和树的压暗都由它驱动，所以不会互相拖后腿 */
    focus: 0,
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
