/**
 * 把当前画面导出成一张可以直接发出去的图片。
 * 用户挂完自己的照片，最自然的下一步就是截图分享 —— 与其拍一堆按钮，
 * 不如直接给一张干净的、带标题的成品图。
 */
import { composer, renderer } from './scene.js';
import { getTheme } from './theme.js';

const TITLE = 'Merry Christmas';
const SUBTITLE = '3D Christmas Tree';

/** @returns {Promise<boolean>} 是否成功触发保存 */
export async function saveImage() {
    const gl = renderer.domElement;

    // WebGL 默认在合成后清空绘制缓冲，必须在同一个任务里先重绘再取像素
    composer.render();

    const canvas = document.createElement('canvas');
    canvas.width = gl.width;
    canvas.height = gl.height;
    const ctx = canvas.getContext('2d');

    ctx.drawImage(gl, 0, 0);
    drawTitle(ctx, canvas.width, canvas.height);

    const blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/png'));
    if (!blob) return false;

    const url = URL.createObjectURL(blob);
    const stamp = new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-');
    const filename = `christmas-tree-${stamp}.png`;

    // 不能靠 'download' in link 判断：iOS Safari 有这个属性但会忽略它
    const opened = isIOS() ? window.open(url, '_blank') : clickDownload(url, filename);

    setTimeout(() => URL.revokeObjectURL(url), 10000);
    return Boolean(opened);
}

function clickDownload(url, filename) {
    const link = document.createElement('a');
    link.download = filename;
    link.href = url;
    link.click();
    return true;
}

function isIOS() {
    const ua = navigator.userAgent;
    return /iPad|iPhone|iPod/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1);
}

function drawTitle(ctx, width, height) {
    const scale = width / 1600;
    const palette = getTheme();
    const accent = palette ? palette.coreCss : '#ffcc55';
    const bright = palette ? palette.starCss : '#ffeebb';

    ctx.textAlign = 'center';
    ctx.shadowColor = accent;
    ctx.shadowBlur = 42 * scale;

    const size = Math.round(52 * scale);
    ctx.font = `400 ${size}px Cinzel, "Times New Roman", serif`;
    ctx.letterSpacing = `${Math.round(6 * scale)}px`;

    const gradient = ctx.createLinearGradient(0, 60 * scale, 0, 60 * scale + size);
    gradient.addColorStop(0, '#ffffff');
    gradient.addColorStop(1, accent);
    ctx.fillStyle = gradient;
    ctx.fillText(TITLE, width / 2, (60 + 52) * scale);

    ctx.shadowBlur = 0;
    ctx.letterSpacing = `${Math.round(8 * scale)}px`;
    ctx.font = `400 ${Math.round(13 * scale)}px ui-monospace, Menlo, monospace`;
    ctx.fillStyle = bright;
    ctx.globalAlpha = 0.45;
    ctx.fillText(SUBTITLE, width / 2, (60 + 52 + 34) * scale);
    ctx.globalAlpha = 1;
}
