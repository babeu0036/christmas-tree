/**
 * 入口：搭场景 → 等用户在向导里配色、传照片 → 建树 → 跑渲染循环。
 *
 * 和原版不同的地方：树不是页面一打开就有的。用户先选颜色、传照片，
 * 点「生成圣诞树」才开始建几何体并播放生长动画。
 */
import { CONFIG, STATE, applyQuality } from './config.js';
import {
    initScene, composer, controls, mainGroup, clock,
    refreshSceneTheme, updateBackdrop, scene, camera, renderer,
} from './scene.js';
import { buildTreeBody, updateTreeBody } from './treeBody.js';
import { buildOrnaments, updateOrnaments } from './ornaments.js';
import { initPhotos, buildPhotos, updatePhotos, cycleFocus, focusProgress } from './photos.js';
import { createSnow, updateSnow } from './snow.js';
import { createDecor, updateDecor } from './decor.js';
import { initUI, hideLoader, revealStage, setStatus, setGenText, showToast } from './ui.js';
import { initGestures, gesturesAvailable } from './gestures.js';
import { setTheme, getTheme, PRESETS, onThemeChange } from './theme.js';
import { damp } from './utils.js';

function boot() {
    const tier = applyQuality();
    console.info(
        `[tree] 画质：${tier} · 颗粒 ${CONFIG.counts.body} / 挂饰 ${CONFIG.counts.ornaments} / 雪 ${CONFIG.counts.snow}` +
        '（可用 ?quality=high|medium|low 强制指定）'
    );

    const params = new URLSearchParams(location.search);
    const demoMode = params.get('demo');
    const presetColor = params.get('color');

    // 演示链接：?demo=1&color=79d5ff 跳过向导直接生成，方便分享或截图
    const preset = PRESETS[0];
    setTheme(presetColor
        ? { primary: `#${presetColor.replace('#', '')}` }
        : { primary: preset.primary, accent: preset.accent, glow: preset.glow });

    initScene();
    onThemeChange(refreshSceneTheme);
    refreshSceneTheme();

    initPhotos();
    createDecor();
    createSnow();

    animate();
    hideLoader();

    initUI({
        generate,
        addPhotos: refreshPhotos,
        enableGestures,
        focusNext: () => {
            if (STATE.phase === 'TREE' || STATE.phase === 'SCATTER' || STATE.phase === 'FOCUS') {
                cycleFocus();
            }
        },
    });

    if (demoMode) {
        revealStage();
        if (demoMode === '1') document.body.classList.add('demo');
        generate();
    }

    // 调试用：控制台里可以直接摸到场景对象
    window.__tree = { scene, camera, renderer, STATE, CONFIG, getTheme };
}

/** 用户点了「生成圣诞树」。 */
function generate() {
    if (STATE.phase !== 'SETUP') return;

    setGenText('正在点亮…');
    buildTreeBody();
    setGenText('正在挂装饰…');
    buildOrnaments();
    setGenText('正在挂照片…');
    buildPhotos();

    STATE.phase = 'GROW';
    STATE.grow = 0;

    revealStage();
}

/** 生成之后又加了照片。 */
function refreshPhotos() {
    buildPhotos(false);
}

async function enableGestures() {
    // 双击 HTML 打开是 file:// 协议，浏览器会拦掉跨域脚本和 wasm，
    // 手势必然加载不出来。这里直接说清楚，别让用户干等。
    if (!gesturesAvailable()) {
        setStatus('手势需要 http/https 打开');
        showToast('手势要在 http/https 下才能用：双击「启动.bat」用本地服务器打开，或把页面部署到 GitHub Pages 后再点。');
        return;
    }

    setStatus('正在加载手势库…');
    const btn = document.getElementById('btn-hand');
    if (btn) btn.disabled = true;

    const ok = await initGestures({ onStatus: (text) => {
        setStatus(text);
        if (text.includes('失败') || text.includes('拒绝') || text.includes('不可用')) {
            showToast(text);
        }
    } });

    if (btn) {
        btn.disabled = false;
        btn.textContent = ok ? '✋ 手势已开' : '✋ 手势不可用';
    }
}

/* ---------- 渲染循环 ---------- */

function animate() {
    requestAnimationFrame(animate);

    const dt = Math.min(clock.getDelta(), 0.1); // 切回标签页时 dt 会很大，钳一下
    const elapsed = clock.elapsedTime;

    updateGrowth(dt);
    updateScatter(dt);
    updateFocus(dt);
    updateRotation(dt);
    syncFocusClass();

    // 必须在更新照片之前刷新：FOCUS 模式要把世界坐标换算回 mainGroup 的局部坐标，
    // 而 matrixWorld 默认要等 render() 才更新，那样用的就是上一帧的朝向
    mainGroup.updateMatrixWorld(true);

    updateTreeBody(elapsed);
    updateOrnaments(dt, elapsed);
    updatePhotos(dt, elapsed);
    updateDecor(dt, elapsed);
    updateSnow(dt);
    updateBackdrop(dt, elapsed);

    controls.update();
    composer.render();
}

function updateGrowth(dt) {
    if (STATE.phase !== 'GROW') return;

    STATE.grow = Math.min(STATE.grow + dt / CONFIG.growDuration, 1);

    if (STATE.grow >= 1) {
        STATE.phase = 'TREE';
    }
}

function updateScatter(dt) {
    // 看照片时树只散开一点点：照片在镜头前，树还完整地待在后面当背景
    const target = STATE.phase === 'SCATTER' ? 1 : STATE.phase === 'FOCUS' ? 0.18 : 0;
    STATE.scatter += (target - STATE.scatter) * damp(3.2, dt);
}

/**
 * 「看照片」的进度。照片推向镜头、树压暗、别的照片缩小，全都读这一个值，
 * 所以进入和退出是两段干净的动作，不会一个还在进另一个已经在退。
 */
function updateFocus(dt) {
    const target = STATE.phase === 'FOCUS' ? 1 : 0;
    const speed = target > STATE.focus ? CONFIG.focus.enterSpeed : CONFIG.focus.exitSpeed;
    STATE.focus += (target - STATE.focus) * damp(speed, dt);
    if (Math.abs(target - STATE.focus) < 0.001) STATE.focus = target;
}

/** 看照片时给 body 挂个类，用来显示底部提示。只在状态变化时动一次 DOM。 */
let lastFocusClass = false;
let lastFocusTarget = null;

function syncFocusClass() {
    const focused = STATE.phase === 'FOCUS';

    if (focused !== lastFocusClass) {
        lastFocusClass = focused;
        document.body.classList.toggle('focus-mode', focused);
    }

    // 换了一张也要更新，不然一直显示「第 1 张」
    if (focused && STATE.focusTarget !== lastFocusTarget) {
        lastFocusTarget = STATE.focusTarget;
        const hint = document.getElementById('focus-hint');
        if (hint) {
            const p = focusProgress();
            hint.textContent = p.total
                ? `第 ${p.index} / ${p.total} 张 · 再捏一次换下一张 · 松手回树`
                : '';
        }
    } else if (!focused) {
        lastFocusTarget = null;
    }
}

/** 手势散开时由手的位置驱动旋转，否则缓慢自转。 */
function updateRotation(dt) {
    if (STATE.phase === 'SCATTER' && STATE.hand.detected) {
        const targetY = STATE.hand.x * Math.PI * 0.9;
        const targetX = STATE.hand.y * Math.PI * 0.25;
        STATE.rotation.y += (targetY - STATE.rotation.y) * 3.0 * dt;
        STATE.rotation.x += (targetX - STATE.rotation.x) * 3.0 * dt;
    } else if (!STATE.userControllingCamera) {
        const spin = STATE.phase === 'TREE' ? 0.28 : 0.12;
        STATE.rotation.y += spin * dt;
        if (STATE.phase === 'TREE') {
            STATE.rotation.x += (0 - STATE.rotation.x) * 2.0 * dt;
        }
    }

    mainGroup.rotation.y = STATE.rotation.y;
    mainGroup.rotation.x = STATE.rotation.x;
}

boot();
