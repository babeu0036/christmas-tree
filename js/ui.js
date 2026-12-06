/**
 * 界面：三步向导（配色 → 照片 → 点亮）、HUD 按钮、换色面板、快捷键。
 *
 * 配色是三个独立颜色（树身 / 点缀 / 光环），预设只是快捷起点，
 * 每一项都可以单独改，也可以一键随机。
 *
 * 这个模块只碰 DOM，不碰 three.js —— 真正建树、换色的动作都通过 initUI() 传进来
 * 的回调交给 main.js，避免 ui ←→ scene 之间绕成一团循环依赖。
 */
import { PRESETS, setTheme, getTheme, onThemeChange, randomSpec } from './theme.js';
import { loadFiles } from './photos.js';
import { STATE } from './config.js';
import { saveImage } from './capture.js';

let handlers = {};
let generating = false;
let thumbCount = 0;

const el = {};
const editors = [];

export function initUI(h = {}) {
    handlers = h;
    cacheElements();

    editors.push(createColorEditor(el.colorSlots));
    editors.push(createColorEditor(el.panelColorSlots));

    buildPresets(el.swatches);
    buildPresets(el.panelSwatches);

    el.randomColor?.addEventListener('click', () => setTheme(randomSpec()));
    el.panelRandom?.addEventListener('click', () => setTheme(randomSpec()));

    bindEvents();
    syncColorUI(getTheme());
    onThemeChange(syncColorUI);
}

function cacheElements() {
    const ids = [
        'setup', 'step-color', 'step-photo', 'step-gen', 'gen-text',
        'color-slots', 'swatches', 'random-color', 'palette-preview',
        'to-photos', 'back-color', 'generate',
        'dropzone', 'file-input', 'folder-input', 'thumbs', 'photo-count', 'photo-note',
        'hud', 'btn-save', 'btn-color', 'btn-add', 'btn-hand', 'btn-help',
        'color-panel', 'panel-color-slots', 'panel-swatches', 'panel-random', 'panel-done',
        'help-dialog', 'help-close', 'webcam-wrapper', 'webcam', 'status-info', 'debug-info',
        'loader',
    ];
    for (const id of ids) {
        el[toCamel(id)] = document.getElementById(id);
    }
}

function toCamel(id) {
    return id.replace(/-([a-z])/g, (_, c) => c.toUpperCase());
}

/* ============ 配色 ============ */

const SLOTS = [
    { key: 'primary', name: '树身' },
    { key: 'accent', name: '点缀' },
    { key: 'glow', name: '光环' },
];

/** 三个颜色输入框。wizard 和 HUD 面板各建一份，共用同一份主题状态。 */
function createColorEditor(container) {
    if (!container) return null;

    container.innerHTML = '';
    const inputs = {};

    for (const slot of SLOTS) {
        const label = document.createElement('label');
        label.className = 'color-slot';
        label.innerHTML = `
            <span class="slot-name">${slot.name}</span>
            <input type="color" data-slot="${slot.key}">
            <em data-hex="${slot.key}">#000000</em>
        `;

        const input = label.querySelector('input');
        input.addEventListener('input', (e) => {
            setTheme({ ...getTheme().spec, [slot.key]: e.target.value });
        });

        inputs[slot.key] = label;
        container.appendChild(label);
    }

    return { container, inputs };
}

function buildPresets(container) {
    if (!container) return;
    container.innerHTML = '';

    for (const preset of PRESETS) {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'swatch';
        btn.dataset.primary = preset.primary;
        btn.title = `${preset.name}：${preset.primary} / ${preset.accent} / ${preset.glow}`;
        btn.style.setProperty('--swatch', preset.primary);
        btn.innerHTML = `<span class="swatch-dot"></span><em>${preset.name}</em>`;

        btn.addEventListener('click', () => {
            setTheme({ primary: preset.primary, accent: preset.accent, glow: preset.glow });
        });

        container.appendChild(btn);
    }
}

function syncColorUI(palette) {
    if (!palette) return;

    const spec = palette.spec;

    // 界面的强调色跟着主色走
    document.documentElement.style.setProperty('--accent', palette.coreCss);
    document.documentElement.style.setProperty('--accent-soft', hexToRgba(palette.coreCss, 0.3));
    document.documentElement.style.setProperty('--glow', palette.starCss);

    // 所有编辑器的输入框都要跟上（两处 UI 共享同一份主题）
    document.querySelectorAll('.color-slot input[type="color"]').forEach((input) => {
        const key = input.dataset.slot;
        if (spec[key] && input.value.toLowerCase() !== spec[key].toLowerCase()) {
            input.value = spec[key];
        }
        const hexEl = input.parentElement.querySelector(`[data-hex="${key}"]`);
        if (hexEl) hexEl.textContent = spec[key];
    });

    document.querySelectorAll('.swatch').forEach((dot) => {
        dot.classList.toggle(
            'is-active',
            dot.dataset.primary.toLowerCase() === spec.primary.toLowerCase()
        );
    });
}

function hexToRgba(hex, alpha) {
    const n = parseInt(hex.replace('#', ''), 16);
    return `rgba(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255}, ${alpha})`;
}

/* ============ 事件 ============ */

function bindEvents() {
    el.toPhotos?.addEventListener('click', () => goStep(2));
    el.backColor?.addEventListener('click', () => goStep(1));
    el.generate?.addEventListener('click', startGeneration);

    el.fileInput?.addEventListener('change', (e) => {
        const files = Array.from(e.target.files || []);
        e.target.value = '';
        handleFiles(files);
    });
    el.folderInput?.addEventListener('change', (e) => {
        const files = Array.from(e.target.files || []);
        e.target.value = '';
        handleFiles(files);
    });

    setupDropzone();

    el.btnSave?.addEventListener('click', onSave);
    el.btnColor?.addEventListener('click', () => el.colorPanel.classList.toggle('is-open'));
    el.panelDone?.addEventListener('click', () => el.colorPanel.classList.remove('is-open'));
    el.btnAdd?.addEventListener('click', () => el.fileInput?.click());
    el.btnHand?.addEventListener('click', () => handlers.enableGestures?.());
    el.btnHelp?.addEventListener('click', () => toggleDialog(true));
    el.helpClose?.addEventListener('click', () => toggleDialog(false));
    el.helpDialog?.addEventListener('click', (e) => {
        if (e.target === el.helpDialog) toggleDialog(false);
    });

    window.addEventListener('keydown', onKeyDown);
}

function setupDropzone() {
    const zone = el.dropzone;
    if (!zone) return;

    zone.addEventListener('click', (e) => {
        if (e.target.closest('label')) return;
        el.fileInput?.click();
    });

    zone.addEventListener('dragover', (e) => {
        e.preventDefault();
        zone.classList.add('is-over');
    });
    zone.addEventListener('dragleave', () => zone.classList.remove('is-over'));
    zone.addEventListener('drop', (e) => {
        e.preventDefault();
        zone.classList.remove('is-over');
        const files = Array.from(e.dataTransfer?.files || []);
        handleFiles(files);
    });
}

/* ============ 选图 ============ */

async function handleFiles(files) {
    const list = files.filter((f) => f && f.type && f.type.startsWith('image/'));
    if (!list.length) {
        setNote('没识别到图片文件（HEIC 之类的格式浏览器可能读不了）');
        return;
    }

    if (el.generate) {
        el.generate.disabled = true;
        el.generate.textContent = '读取照片…';
    }

    const thumbs = await loadFiles(list);

    if (el.generate) {
        el.generate.disabled = false;
        el.generate.textContent = '生成圣诞树';
    }

    if (!thumbs.length) {
        setNote('这些照片都读不出来，换几张试试');
        return;
    }

    appendThumbs(thumbs);
    setNote('');

    // 已经生成过树 → 直接把新照片挂上去
    if (STATE.phase !== 'SETUP') handlers.addPhotos?.();
}

function appendThumbs(thumbs) {
    for (const t of thumbs) {
        thumbCount++;
        if (thumbCount > 12) continue;

        const img = document.createElement('img');
        img.src = t.thumb;
        img.alt = t.name || '照片';
        el.thumbs.appendChild(img);
    }

    if (el.photoCount) {
        el.photoCount.textContent = thumbCount > 12
            ? `已加载 ${thumbCount} 张（这里只显示前 12 张）`
            : `已加载 ${thumbCount} 张`;
    }
}

function setNote(text) {
    if (el.photoNote) el.photoNote.textContent = text;
}

/* ============ 向导 ============ */

function goStep(n) {
    el.stepColor.hidden = n !== 1;
    el.stepPhoto.hidden = n !== 2;
    el.stepGen.hidden = n !== 3;

    document.querySelectorAll('.step-tab').forEach((tab) => {
        tab.classList.toggle('is-active', Number(tab.dataset.step) <= n);
    });
}

function startGeneration() {
    if (generating) return;
    generating = true;

    goStep(3);
    setGenText('正在点亮…');

    // 让浏览器先把「点亮中」这帧画出来，再做几百毫秒的建树计算
    requestAnimationFrame(() => requestAnimationFrame(() => handlers.generate?.()));
}

export function setGenText(text) {
    if (el.genText) el.genText.textContent = text;
}

/** 生长开始后把向导淡出，露出画布和 HUD。 */
export function revealStage() {
    el.setup?.classList.add('is-hidden');
    setTimeout(() => {
        if (el.setup) el.setup.hidden = true;
    }, 700);

    if (el.hud) {
        el.hud.hidden = false;
        requestAnimationFrame(() => el.hud.classList.add('is-visible'));
    }
}

/* ============ HUD ============ */

async function onSave(e) {
    const btn = e.currentTarget;
    const label = btn.textContent;
    btn.disabled = true;
    btn.textContent = '保存中…';

    try {
        const ok = await saveImage();
        btn.textContent = ok ? '已保存' : '保存失败';
    } catch (err) {
        console.error('[tree] 保存图片失败', err);
        btn.textContent = '保存失败';
    }

    setTimeout(() => {
        btn.textContent = label;
        btn.disabled = false;
    }, 1600);
}

function toggleDialog(show) {
    if (!el.helpDialog) return;
    el.helpDialog.hidden = !show;
}

/* ============ 快捷键 / 状态 ============ */

function onKeyDown(e) {
    if (e.target instanceof HTMLInputElement) return;
    if (e.metaKey || e.ctrlKey || e.altKey) return;

    if (e.key === 'Escape') {
        toggleDialog(false);
        el.colorPanel?.classList.remove('is-open');
        return;
    }

    switch (e.key.toLowerCase()) {
        case 'h':
            document.body.classList.toggle('ui-hidden');
            break;
        case 'd':
            document.body.classList.toggle('debug');
            break;
        case 'f':
            if (STATE.phase === 'SETUP' || STATE.phase === 'GROW') return;
            handlers.focusNext?.();
            break;
        case 't':
            if (STATE.phase === 'SETUP' || STATE.phase === 'GROW') return;
            STATE.phase = 'TREE';
            STATE.focusTarget = null;
            break;
        case 's':
            if (STATE.phase === 'SETUP' || STATE.phase === 'GROW') return;
            STATE.phase = 'SCATTER';
            STATE.focusTarget = null;
            break;
    }
}

export function setStatus(text) {
    if (el.statusInfo) el.statusInfo.textContent = text;
}

let toastTimer = 0;

/** 一条 4 秒后自动消失的提示，用来解释「为什么手势用不了」这类问题 */
export function showToast(text, ms = 4200) {
    let toast = document.getElementById('toast');
    if (!toast) {
        toast = document.createElement('div');
        toast.id = 'toast';
        document.body.appendChild(toast);
    }

    toast.textContent = text;
    toast.classList.add('is-visible');

    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => toast.classList.remove('is-visible'), ms);
}

export function hideLoader() {
    const loader = el.loader || document.getElementById('loader');
    if (!loader) return;
    loader.style.opacity = '0';
    setTimeout(() => loader.remove(), 700);
}
