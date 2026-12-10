/**
 * Three.js Geometry Video Loader & Unpacker (79.8 KB H.264 3W×H Luma -> THREE.DataArrayTexture).
 *
 * Loads cloth_geom.mp4 and cloth_geom.json relative to import.meta.url, pre-fills with
 * a smooth rest-state drape so frame 0 renders immediately, then unpacks all 90 H.264 frames
 * into a 1.1 MB R8 DataArrayTexture for 120–240Hz bidirectional scrubbing!
 */

import * as THREE from '../../../assets/vendor/three@0.186.1/three.module.js';

export class ThreeGeometryVideo {
  constructor() {
    this.mp4Url = new URL('../../assets/cloth_geom.mp4', import.meta.url).href;
    this.metaUrl = new URL('../../assets/cloth_geom.json', import.meta.url).href;
    this.meta = null;
    this.texture = null;
    this.frameData = null;
    this.loadedFrames = 0;
    this.ready = false;
    this.status = 'loading';
  }

  async load(onProgress) {
    const res = await fetch(this.metaUrl);
    if (!res.ok) throw new Error(`Failed to fetch ${this.metaUrl}`);
    this.meta = await res.json();

    const { videoWidth: vw, videoHeight: vh, frames } = this.meta;
    this.frameData = new Uint8Array(vw * vh * frames);
    this._fillFallbackFrames();

    this.texture = new THREE.DataArrayTexture(this.frameData, vw, vh, frames);
    this.texture.format = THREE.RedFormat;
    this.texture.type = THREE.UnsignedByteType;
    this.texture.minFilter = THREE.LinearFilter;
    this.texture.magFilter = THREE.LinearFilter;
    this.texture.wrapS = THREE.ClampToEdgeWrapping;
    this.texture.wrapT = THREE.ClampToEdgeWrapping;
    this.texture.unpackAlignment = 1;
    this.texture.needsUpdate = true;
    this.ready = true;

    try {
      await this._decodeMp4Frames(onProgress);
      this.status = 'decoded';
    } catch (err) {
      console.warn('[ThreeGeometryVideo] Fallback drape active:', err);
      this.status = 'fallback';
    }
  }

  _fillFallbackFrames() {
    const { width: w, height: h, videoWidth: vw, videoHeight: vh, frames, boundsMin, boundsMax } = this.meta;
    const range = [
      boundsMax[0] - boundsMin[0],
      boundsMax[1] - boundsMin[1],
      boundsMax[2] - boundsMin[2],
    ];
    for (let f = 0; f < frames; f++) {
      const phase = f / Math.max(1, frames - 1);
      const offset = f * vw * vh;
      for (let y = 0; y < h; y++) {
        // Increasing y -> +Z so cross(dP/dv, dP/du) = cross(+Z, +X) = +Y upward normal!
        const v = y / (h - 1) - 0.5;
        for (let x = 0; x < w; x++) {
          const u = x / (w - 1) - 0.5;
          const r = Math.hypot(u, v);
          const ang = phase * 2.4 * Math.exp(-r * 1.4);
          const wx = (u * Math.cos(ang) - v * Math.sin(ang)) * 2.4;
          const wz = (u * Math.sin(ang) + v * Math.cos(ang)) * 2.4 - phase * 0.9;
          const wy = 1.2 + 0.25 * Math.cos(r * 3.5) + 0.18 * Math.sin(u * 6.0 + phase * 5.0);
          this.frameData[offset + y * vw + x] = Math.max(0, Math.min(255, Math.round(((wx - boundsMin[0]) / range[0]) * 255)));
          this.frameData[offset + y * vw + w + x] = Math.max(0, Math.min(255, Math.round(((wy - boundsMin[1]) / range[1]) * 255)));
          this.frameData[offset + y * vw + 2 * w + x] = Math.max(0, Math.min(255, Math.round(((wz - boundsMin[2]) / range[2]) * 255)));
        }
      }
    }
  }

  async _decodeMp4Frames(onProgress) {
    const { videoWidth: vw, videoHeight: vh, frames, fps } = this.meta;
    // Fetch the tiny 80 KB MP4 into an in-memory Blob URL so frame seeking never hits HTTP Range limits!
    const mp4Res = await fetch(this.mp4Url);
    if (!mp4Res.ok) throw new Error(`Failed to fetch ${this.mp4Url}`);
    const blobUrl = URL.createObjectURL(await mp4Res.blob());

    const video = document.createElement('video');
    video.src = blobUrl;
    video.muted = true;
    video.playsInline = true;
    video.preload = 'auto';

    try {
      await new Promise((resolve, reject) => {
        video.onloadeddata = () => resolve();
        video.onerror = () => reject(new Error('Video load failed'));
        video.load();
      });

      const canvas = document.createElement('canvas');
      canvas.width = vw;
      canvas.height = vh;
      const ctx = canvas.getContext('2d', { willReadFrequently: true });

      const captureFrame = (frameIdx) => {
        ctx.drawImage(video, 0, 0, vw, vh);
        const rgba = ctx.getImageData(0, 0, vw, vh).data;
        const base = frameIdx * vw * vh;
        for (let i = 0, j = 0; i < vw * vh; i++, j += 4) {
          this.frameData[base + i] = rgba[j];
        }
        this.texture.needsUpdate = true;
        this.loadedFrames = Math.max(this.loadedFrames, frameIdx + 1);
        if (onProgress) onProgress(this.loadedFrames, frames);
      };

      const captured = new Uint8Array(frames);
      let count = 0;

      if ('requestVideoFrameCallback' in HTMLVideoElement.prototype) {
        video.playbackRate = 3.0;
        let lastIdx = -1;
        await new Promise((resolve) => {
          const timeout = setTimeout(resolve, 3500);
          const stallCheck = setTimeout(() => {
            if (count < 2) {
              clearTimeout(timeout);
              resolve();
            }
          }, 1200);
          const onFrame = (_now, meta) => {
            const idx = Math.max(0, Math.min(frames - 1, Math.round(meta.mediaTime * fps)));
            if (!captured[idx]) {
              captured[idx] = 1;
              captureFrame(idx);
              if (lastIdx >= 0 && idx > lastIdx + 1) {
                for (let k = lastIdx + 1; k < idx; k++) {
                  if (!captured[k]) {
                    this.frameData.copyWithin(k * vw * vh, idx * vw * vh, (idx + 1) * vw * vh);
                    captured[k] = 1;
                    count++;
                  }
                }
              }
              lastIdx = idx;
              count++;
            }
            if (count >= frames - 2 || video.ended) {
              clearTimeout(timeout);
              clearTimeout(stallCheck);
              resolve();
              return;
            }
            video.requestVideoFrameCallback(onFrame);
          };
          video.requestVideoFrameCallback(onFrame);
          video.play().catch(() => {
            clearTimeout(timeout);
            clearTimeout(stallCheck);
            resolve();
          });
        });
        video.pause();
      }

      // If playback didn't capture the full sequence (e.g. throttled tab or autoplay block),
      // deterministically seek-capture the remaining frames directly from the 80 KB RAM Blob!
      if (count < frames - 6) {
        const dur = Math.max(0.1, video.duration || frames / fps);
        for (let f = 0; f < frames; f += 2) {
          if (captured[f]) continue;
          video.currentTime = Math.min(dur - 0.01, f / fps);
          await new Promise((r) => {
            const t = setTimeout(r, 150);
            video.onseeked = () => { clearTimeout(t); r(); };
          });
          captureFrame(f);
          captured[f] = 1;
          if (f + 1 < frames && !captured[f + 1]) {
            this.frameData.copyWithin((f + 1) * vw * vh, f * vw * vh, (f + 1) * vw * vh);
            captured[f + 1] = 1;
          }
        }
      } else {
        let nearest = 0;
        for (let f = 0; f < frames; f++) {
          if (captured[f]) nearest = f;
          else if (captured[nearest]) {
            this.frameData.copyWithin(f * vw * vh, nearest * vw * vh, (nearest + 1) * vw * vh);
          }
        }
      }

      this.texture.needsUpdate = true;
      this.loadedFrames = frames;
      if (onProgress) onProgress(frames, frames);
    } finally {
      URL.revokeObjectURL(blobUrl);
    }
  }

  drawInspectorCanvas(targetCanvas, phase01) {
    if (!this.ready || !this.meta || !targetCanvas) return;
    const { videoWidth: vw, videoHeight: vh, frames } = this.meta;
    const idx = Math.max(0, Math.min(frames - 1, Math.round(phase01 * (frames - 1))));
    const ctx = targetCanvas.getContext('2d');
    const imgData = ctx.createImageData(vw, vh);
    const out = imgData.data;
    const base = idx * vw * vh;
    const tileW = vw / 3;

    for (let y = 0; y < vh; y++) {
      for (let x = 0; x < vw; x++) {
        const i = y * vw + x;
        const lum = this.frameData[base + i];
        const o = i * 4;
        if (x < tileW) {
          out[o] = Math.min(255, lum * 1.05);
          out[o + 1] = Math.round(lum * 0.42);
          out[o + 2] = Math.round(lum * 0.28);
        } else if (x < tileW * 2) {
          out[o] = Math.round(lum * 0.22);
          out[o + 1] = Math.min(255, lum * 1.05);
          out[o + 2] = Math.round(lum * 0.65);
        } else {
          out[o] = Math.round(lum * 0.22);
          out[o + 1] = Math.round(lum * 0.65);
          out[o + 2] = Math.min(255, lum * 1.12);
        }
        out[o + 3] = 255;
      }
    }
    ctx.putImageData(imgData, 0, 0);
  }
}
