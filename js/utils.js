/** 一点小工具，几个模块共用。 */
import * as THREE from 'three';

/** 与帧率无关的插值系数：每秒衰减到 e^-lambda。 */
export function damp(lambda, dt) {
    return 1 - Math.exp(-lambda * dt);
}

export function smoothstep(edge0, edge1, x) {
    const t = Math.min(Math.max((x - edge0) / (edge1 - edge0), 0), 1);
    return t * t * (3 - 2 * t);
}

/**
 * 没传照片时的占位图：一张带渐变的拍立得色块。
 * 纯本地 canvas 生成，不依赖外链图床 —— 断网也能看。
 */
export function createPlaceholderTexture(index = 0) {
    const size = 256;
    const canvas = document.createElement('canvas');
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext('2d');

    const hues = [345, 42, 200, 160, 275, 20];
    const hue = hues[index % hues.length];

    const grad = ctx.createLinearGradient(0, 0, size, size);
    grad.addColorStop(0, `hsl(${hue}, 70%, 62%)`);
    grad.addColorStop(1, `hsl(${(hue + 40) % 360}, 60%, 32%)`);
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, size, size);

    // 一点点雪花的暗示
    ctx.fillStyle = 'rgba(255,255,255,0.75)';
    for (let i = 0; i < 26; i++) {
        const r = Math.random() * 2.4 + 0.6;
        ctx.beginPath();
        ctx.arc(Math.random() * size, Math.random() * size, r, 0, Math.PI * 2);
        ctx.fill();
    }

    ctx.strokeStyle = 'rgba(255,255,255,0.35)';
    ctx.lineWidth = 6;
    ctx.strokeRect(12, 12, size - 24, size - 24);

    const texture = new THREE.CanvasTexture(canvas);
    texture.colorSpace = THREE.SRGBColorSpace;
    return texture;
}
