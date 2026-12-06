/**
 * MediaPipe 手势识别（可选功能）。
 *
 * 这块是「锦上添花」：没有摄像头、用户拒绝授权、CDN 连不上，都只会让手势失效，
 * 不能影响 3D 场景。所以它不参与启动流程，用户点了「开启手势」才去动态加载。
 *
 * 注意：手势必须在 http / https 下才能用。
 * 双击 HTML 是 file:// 协议，浏览器会拦截跨域脚本和 wasm 的加载，
 * 表现就是永远卡在「正在加载」—— 这不是网络慢，是协议不允许。
 */
import { CONFIG, STATE } from './config.js';
import { cycleFocus } from './photos.js';

/**
 * 几个 CDN 轮着试：jsDelivr 在国内时好时坏，unpkg 和 esm.sh 可以兜底。
 * 用完整 URL 而不是包名，因为单文件版没有 importmap。
 */
const MODULE_CDNS = [
    'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.3/+esm',
    'https://unpkg.com/@mediapipe/tasks-vision@0.10.3/+esm',
    'https://esm.sh/@mediapipe/tasks-vision@0.10.3',
];

const WASM_CDNS = [
    'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.3/wasm',
    'https://unpkg.com/@mediapipe/tasks-vision@0.10.3/wasm',
];

const MODEL_PATH =
    'https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task';

const MODE_LABEL = {
    TREE: '握拳 · 聚成树',
    SCATTER: '张开 · 星云',
    FOCUS: '捏合 · 看照片（再捏一次换一张）',
};

const ERROR_LIMIT = 30;
const HAND_LOST_MS = 700;
const CONFIRM_FRAMES = 2;
/** 单个 CDN 多久没响应就换下一个 */
const LOAD_TIMEOUT_MS = 15000;

let handLandmarker = null;
let video = null;
let lastVideoTime = -1;
let consecutiveErrors = 0;
let running = false;
let onStatus = () => {};

let pendingGesture = 'NONE';
let pendingCount = 0;
let lastReleaseAt = 0;
let lastHandSeen = 0;

/** 手势能不能用，先看协议：file:// 下浏览器会拦 wasm，怎么等都没用 */
export function gesturesAvailable() {
    return location.protocol === 'http:' || location.protocol === 'https:';
}

function withTimeout(promise, ms, label) {
    return new Promise((resolve, reject) => {
        const timer = setTimeout(() => reject(new Error(`${label} 超时`)), ms);
        promise.then(
            (value) => { clearTimeout(timer); resolve(value); },
            (err) => { clearTimeout(timer); reject(err); }
        );
    });
}

/**
 * @param {{onStatus?: (text: string) => void}} options
 * @returns {Promise<boolean>} 手势是否真的跑起来了
 */
export async function initGestures(options = {}) {
    onStatus = options.onStatus || onStatus;
    if (running) return true;

    video = document.getElementById('webcam');

    if (!gesturesAvailable()) {
        onStatus('手势需要 http/https 打开');
        return false;
    }

    onStatus('正在加载手势库…');
    let FilesetResolver;
    let HandLandmarker;

    for (const url of MODULE_CDNS) {
        try {
            const mod = await withTimeout(import(/* @vite-ignore */ url), LOAD_TIMEOUT_MS, '手势库');
            FilesetResolver = mod.FilesetResolver;
            HandLandmarker = mod.HandLandmarker;
            break;
        } catch (err) {
            console.warn('[tree] 这个 CDN 没加载成功，换下一个：', url, err);
        }
    }

    if (!HandLandmarker) {
        onStatus('手势库加载失败 · 检查网络后重试');
        return false;
    }

    onStatus('正在下载手势模型（约 8MB）…');

    for (const wasmPath of WASM_CDNS) {
        try {
            const vision = await withTimeout(FilesetResolver.forVisionTasks(wasmPath), LOAD_TIMEOUT_MS, '手势模型');
            handLandmarker = await withTimeout(
                HandLandmarker.createFromOptions(vision, {
                    baseOptions: { modelAssetPath: MODEL_PATH, delegate: 'GPU' },
                    runningMode: 'VIDEO',
                    numHands: 1,
                }),
                LOAD_TIMEOUT_MS,
                '手势模型'
            );
            break;
        } catch (err) {
            console.warn('[tree] 模型加载失败：', wasmPath, err);
            handLandmarker = null;
        }
    }

    if (!handLandmarker) {
        onStatus('手势模型加载失败 · 需要能访问 storage.googleapis.com');
        return false;
    }

    if (!navigator.mediaDevices?.getUserMedia) {
        onStatus('此浏览器不支持摄像头 · 鼠标仍可操作');
        return false;
    }

    onStatus('正在请求摄像头权限…');

    try {
        const stream = await navigator.mediaDevices.getUserMedia({
            video: { width: { ideal: 640 }, height: { ideal: 480 }, frameRate: { ideal: 30 } },
        });
        video.srcObject = stream;
        video.addEventListener('loadeddata', predict, { once: true });
        document.getElementById('webcam-wrapper').hidden = false;
        running = true;
        onStatus('摄像头已开启，伸手试试');
        return true;
    } catch (err) {
        console.warn('[tree] 摄像头不可用', err);
        onStatus(err?.name === 'NotAllowedError'
            ? '摄像头权限被拒绝 · 点地址栏的锁图标允许后再试'
            : '摄像头不可用 · 鼠标仍可操作');
        return false;
    }
}

function predict() {
    // rAF 必须排在最前：detectForVideo 一旦抛错，循环就再也排不上队
    requestAnimationFrame(predict);

    if (!handLandmarker || !video || video.currentTime === lastVideoTime) return;
    lastVideoTime = video.currentTime;

    try {
        process(handLandmarker.detectForVideo(video, performance.now()));
    } catch (err) {
        if (++consecutiveErrors === ERROR_LIMIT) {
            console.warn('[tree] 手势识别连续出错，已降级为鼠标操作', err);
            onStatus('手势识别异常 · 鼠标仍可操作');
        }
        return;
    }

    consecutiveErrors = 0;

    if (!STATE.hand.detected && STATE.phase === 'FOCUS' && performance.now() - lastHandSeen > HAND_LOST_MS) {
        STATE.phase = 'TREE';
        STATE.focusTarget = null;
        onStatus('手离开画面 · 回到树');
    }
}

function process(result) {
    const now = performance.now();

    if (!result.landmarks?.length) {
        STATE.hand.detected = false;
        pendingGesture = 'NONE';
        pendingCount = 0;
        return;
    }

    const lm = result.landmarks[0];
    const wrist = lm[0];
    const middleMCP = lm[9];

    const handSize = Math.hypot(middleMCP.x - wrist.x, middleMCP.y - wrist.y);
    if (handSize < CONFIG.gestures.minHandSize) {
        STATE.hand.detected = false;
        return;
    }

    STATE.hand.detected = true;
    lastHandSeen = now;

    // 预览画面用 CSS 翻转过，坐标也要镜像，否则手往右树往左
    STATE.hand.x = -(middleMCP.x - 0.5) * 2;
    STATE.hand.y = (middleMCP.y - 0.5) * 2;

    const g = CONFIG.gestures;

    // 逐根手指判断是否伸直：指尖比指节离手腕更远，就是伸着
    const extended = [
        isExtended(lm, 8, 6, wrist, handSize),   // 食指
        isExtended(lm, 12, 10, wrist, handSize), // 中指
        isExtended(lm, 16, 14, wrist, handSize), // 无名指
        isExtended(lm, 20, 18, wrist, handSize), // 小指
    ];
    const extendedCount = extended.filter(Boolean).length;

    const pinch = Math.hypot(lm[4].x - lm[8].x, lm[4].y - lm[8].y) / handSize;

    if (STATE.phase === 'GROW' || STATE.phase === 'SETUP') return;

    // ——— 1. 已经在看照片：只看「还捏没捏着」，松开就回树 ———
    if (STATE.phase === 'FOCUS') {
        if (pinch < g.pinchExit) return;

        STATE.phase = 'TREE';
        STATE.focusTarget = null;
        lastReleaseAt = now;
        onStatus('松开 · 回到树');
        return;
    }

    // ——— 2. 捏合：拇指和食指贴住，并且食指是伸着的 ———
    // 加「食指伸着」这个条件，握拳时拇指正好贴着食指也不会被误判成捏合
    const pinching = pinch < g.pinchEnter && extended[0] && extendedCount <= 2;

    if (pinching) {
        // 松手后的一小段冷静期，防止手还没张开又被判成捏合
        if (now - lastReleaseAt < g.releaseCooldownMs) return;
        if (cycleFocus()) onStatus(MODE_LABEL.FOCUS);
        return;
    }

    // ——— 3. 握拳 / 张开：用手指根数判定，两套手势互斥 ———
    let gesture = 'NONE';
    if (extendedCount === 0) gesture = 'FIST';
    else if (extendedCount >= 3) gesture = 'OPEN';

    if (gesture === pendingGesture) pendingCount++;
    else {
        pendingGesture = gesture;
        pendingCount = 1;
    }
    if (pendingCount < CONFIRM_FRAMES || gesture === 'NONE') return;

    if (gesture === 'FIST' && STATE.phase !== 'TREE') {
        STATE.phase = 'TREE';
        STATE.focusTarget = null;
        onStatus(MODE_LABEL.TREE);
    } else if (gesture === 'OPEN' && STATE.phase !== 'SCATTER') {
        // 刚松手那一下手掌是张开的，先别急着炸散
        if (now - lastReleaseAt < g.releaseCooldownMs) return;
        STATE.phase = 'SCATTER';
        STATE.focusTarget = null;
        onStatus(MODE_LABEL.SCATTER);
    }
}

/** 指尖比指节离手腕更远 → 这根手指是伸直的 */
function isExtended(lm, tipIdx, pipIdx, wrist, handSize) {
    const tip = lm[tipIdx];
    const pip = lm[pipIdx];
    const dTip = Math.hypot(tip.x - wrist.x, tip.y - wrist.y) / handSize;
    const dPip = Math.hypot(pip.x - wrist.x, pip.y - wrist.y) / handSize;
    return dTip > dPip * 1.05;
}
