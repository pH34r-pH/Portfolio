/**
 * Geometry Video Loader & Unpacker (3W x H Luma-Packed H.264 -> WebGL2 TEXTURE_2D_ARRAY).
 *
 * Downloads the < 100 KB compressed H.264 Geometry Video, decodes it into a
 * GPU R8 TEXTURE_2D_ARRAY (~1.1 MB VRAM) so bidirectional scrubbing via the
 * water-weir stone runs at 120 FPS with zero video-seek lag, and renders a
 * live Picture-in-Picture preview of the raw [ X | Y | Z ] luma stream.
 */

export class GeometryVideoAsset {
  constructor(gl, mp4Url, metaUrl) {
    this.gl = gl;
    this.mp4Url = mp4Url;
    this.metaUrl = metaUrl;
    this.meta = null;
    this.texture = null;
    this.loadedFrames = 0;
    this.ready = false;
    this.frameData = null; // Uint8Array cache for live PiP inspector
    this.status = 'loading';
  }

  async load(onProgress) {
    const res = await fetch(this.metaUrl);
    if (!res.ok) throw new Error(`Failed to fetch ${this.metaUrl}`);
    this.meta = await res.json();

    const { videoWidth: vw, videoHeight: vh, frames } = this.meta;
    const gl = this.gl;

    // Allocate compact R8 2D texture array in VRAM (192 x 64 x 90 = 1.1 MB!)
    this.texture = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D_ARRAY, this.texture);
    gl.texStorage3D(gl.TEXTURE_2D_ARRAY, 1, gl.R8, vw, vh, frames);
    gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);

    this.frameData = new Uint8Array(vw * vh * frames);

    // Pre-fill with procedural rest-state drape so frame 0 renders immediately while unpacking
    this._fillFallbackFrames();
    this.ready = true;

    // Decode actual MP4 frames in background using hidden <video> + canvas extraction
    try {
      await this._decodeMp4Frames(onProgress);
      this.status = 'decoded';
    } catch (err) {
      console.warn('[GeometryVideo] Fallback active:', err);
      this.status = 'fallback';
    }
  }

  _fillFallbackFrames() {
    const { width: w, height: h, videoWidth: vw, videoHeight: vh, frames, boundsMin, boundsMax } = this.meta;
    const gl = this.gl;
    const slice = new Uint8Array(vw * vh);
    const range = [
      boundsMax[0] - boundsMin[0],
      boundsMax[1] - boundsMin[1],
      boundsMax[2] - boundsMin[2],
    ];
    for (let f = 0; f < frames; f++) {
      const phase = f / (frames - 1);
      for (let y = 0; y < h; y++) {
        const v = y / (h - 1) - 0.5;
        for (let x = 0; x < w; x++) {
          const u = x / (w - 1) - 0.5;
          const r = Math.hypot(u, v);
          const ang = phase * 2.4 * Math.exp(-r * 1.4);
          const wx = (u * Math.cos(ang) - v * Math.sin(ang)) * 2.4;
          const wz = (u * Math.sin(ang) + v * Math.cos(ang)) * 2.4 - phase * 0.9;
          const wy = 1.2 + 0.25 * Math.cos(r * 3.5) + 0.18 * Math.sin(u * 6.0 + phase * 5.0);
          slice[y * vw + x] = Math.max(0, Math.min(255, Math.round(((wx - boundsMin[0]) / range[0]) * 255)));
          slice[y * vw + w + x] = Math.max(0, Math.min(255, Math.round(((wy - boundsMin[1]) / range[1]) * 255)));
          slice[y * vw + 2 * w + x] = Math.max(0, Math.min(255, Math.round(((wz - boundsMin[2]) / range[2]) * 255)));
        }
      }
      this.frameData.set(slice, f * vw * vh);
      gl.bindTexture(gl.TEXTURE_2D_ARRAY, this.texture);
      gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
      gl.texSubImage3D(gl.TEXTURE_2D_ARRAY, 0, 0, 0, f, vw, vh, 1, gl.RED, gl.UNSIGNED_BYTE, slice);
    }
  }

  async _decodeMp4Frames(onProgress) {
    const { videoWidth: vw, videoHeight: vh, frames, fps } = this.meta;
    const gl = this.gl;

    const video = document.createElement('video');
    video.src = this.mp4Url;
    video.muted = true;
    video.playsInline = true;
    video.crossOrigin = 'anonymous';
    video.preload = 'auto';

    await new Promise((resolve, reject) => {
      video.onloadeddata = () => resolve();
      video.onerror = () => reject(new Error('Video load failed'));
      video.load();
    });

    const canvas = document.createElement('canvas');
    canvas.width = vw;
    canvas.height = vh;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    const lumaSlice = new Uint8Array(vw * vh);

    const captureFrame = (frameIdx) => {
      ctx.drawImage(video, 0, 0, vw, vh);
      const rgba = ctx.getImageData(0, 0, vw, vh).data;
      for (let i = 0, j = 0; i < lumaSlice.length; i++, j += 4) {
        lumaSlice[i] = rgba[j]; // Grayscale luma (R=G=B)
      }
      this.frameData.set(lumaSlice, frameIdx * vw * vh);
      gl.bindTexture(gl.TEXTURE_2D_ARRAY, this.texture);
      gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
      gl.texSubImage3D(gl.TEXTURE_2D_ARRAY, 0, 0, 0, frameIdx, vw, vh, 1, gl.RED, gl.UNSIGNED_BYTE, lumaSlice);
      this.loadedFrames = Math.max(this.loadedFrames, frameIdx + 1);
      if (onProgress) onProgress(this.loadedFrames, frames);
    };

    // Fast sequential playback capture via requestVideoFrameCallback if supported, else stepped seek
    if ('requestVideoFrameCallback' in HTMLVideoElement.prototype) {
      video.playbackRate = 2.0;
      const captured = new Uint8Array(frames);
      let count = 0;

      await new Promise((resolve) => {
        let done = false;
        const finish = () => {
          if (done) return;
          done = true;
          video.pause();
          resolve();
        };
        const onFrame = (_now, metadata) => {
          if (done) return;
          const idx = Math.min(frames - 1, Math.max(0, Math.round(metadata.mediaTime * fps)));
          if (!captured[idx]) {
            captured[idx] = 1;
            captureFrame(idx);
            count++;
          }
          if (count >= frames - 1 || video.ended) {
            finish();
          } else {
            video.requestVideoFrameCallback(onFrame);
          }
        };
        video.onended = finish;
        video.requestVideoFrameCallback(onFrame);
        video.play().catch(finish);
      });

      // Fill any skipped frames by quick seek so all 90 frames are exact
      for (let f = 0; f < frames; f++) {
        if (!captured[f]) {
          await this._seekAndCapture(video, (f + 0.15) / fps, () => captureFrame(f));
        }
      }
    } else {
      for (let f = 0; f < frames; f++) {
        await this._seekAndCapture(video, (f + 0.15) / fps, () => captureFrame(f));
      }
    }
  }

  _seekAndCapture(video, targetTime, fn) {
    return new Promise((resolve) => {
      const onSeeked = () => {
        video.removeEventListener('seeked', onSeeked);
        fn();
        resolve();
      };
      video.addEventListener('seeked', onSeeked);
      video.currentTime = Math.min(targetTime, Math.max(0, video.duration - 0.005));
    });
  }

  /**
   * Draw the raw [ X | Y | Z ] luma-packed Geometry Video frame into a PiP inspector canvas.
   */
  drawInspectorCanvas(canvas, normPhase) {
    if (!this.ready || !this.meta || !this.frameData) return;
    const { videoWidth: vw, videoHeight: vh, frames } = this.meta;
    if (canvas.width !== vw || canvas.height !== vh) {
      canvas.width = vw;
      canvas.height = vh;
    }
    const ctx = canvas.getContext('2d');
    const img = ctx.createImageData(vw, vh);
    const f = Math.min(frames - 1, Math.max(0, Math.round(normPhase * (frames - 1))));
    const offset = f * vw * vh;
    const w = vw / 3;

    // Color-tint [X=cobalt | Y=cyan | Z=ice-blue] subtly so the 3 packed strips read instantly
    for (let y = 0; y < vh; y++) {
      for (let x = 0; x < vw; x++) {
        const i = y * vw + x;
        const v = this.frameData[offset + i];
        const j = i * 4;
        if (x < w) {
          img.data[j] = v * 0.35;
          img.data[j + 1] = v * 0.72;
          img.data[j + 2] = v;
        } else if (x < 2 * w) {
          img.data[j] = v * 0.25;
          img.data[j + 1] = v * 0.96;
          img.data[j + 2] = v;
        } else {
          img.data[j] = v * 0.65;
          img.data[j + 1] = v * 0.88;
          img.data[j + 2] = v;
        }
        img.data[j + 3] = 255;
      }
    }
    ctx.putImageData(img, 0, 0);
  }
}
