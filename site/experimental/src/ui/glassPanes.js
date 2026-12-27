/**
 * Contextual Etched Glass Pane Controller — Mobile-First Bottom Sheet (S26 Ultra) + Desktop Side Slab.
 * Supports collapsible peek state on portrait mobile so >82% of the viewport stays open for 3D interaction,
 * plus selectable natural fabric finish chips for Demo 01.
 */

import { Spring1D } from '../sim/springPhysics.js';
import { FABRIC_FINISHES } from './demos.js';

export class GlassPaneController {
  constructor({ onFabricChange, onInspectToggle, onRelightIncense } = {}) {
    this.onFabricChange = onFabricChange;
    this.onInspectToggle = onInspectToggle;
    this.onRelightIncense = onRelightIncense;

    this.paneEl = document.getElementById('glass-pane');
    this.sheetToggleBtn = document.getElementById('sheet-toggle');
    this.codeEl = document.getElementById('pane-code');
    this.titleEl = document.getElementById('pane-title');
    this.subtitleEl = document.getElementById('pane-subtitle');
    this.summaryEl = document.getElementById('pane-summary');
    this.whyEl = document.getElementById('pane-why');
    this.contextEl = document.getElementById('pane-context');
    this.specsEl = document.getElementById('pane-specs');
    this.weirReadoutEl = document.getElementById('weir-readout');
    this.weirLabelEl = document.getElementById('weir-label');
    this.fabricRowEl = document.getElementById('fabric-row');
    this.pipEl = document.getElementById('geom-pip');
    this.pipCanvas = document.getElementById('geom-pip-canvas');
    this.pipFrameEl = document.getElementById('pip-frame-readout');

    this.slide = new Spring1D(1, 175, 24);
    this.tiltX = new Spring1D(0, 90, 16);
    this.tiltY = new Spring1D(0, 90, 16);
    this.visible = true;
    this.mobileExpanded = false; // Starts in compact peek bar on mobile!
    this.isMobile = false;
    this.lastContextText = '';
    this.currentDemo = null;
    this.activeFabricId = 0;

    this._buildFabricChips();

    if (this.sheetToggleBtn) {
      this.sheetToggleBtn.addEventListener('click', () => {
        this.setMobileExpanded(!this.mobileExpanded);
      });
    }
  }

  _buildFabricChips() {
    if (!this.fabricRowEl) return;
    this.fabricRowEl.innerHTML = '';
    this.fabricBtns = FABRIC_FINISHES.map((fin) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'fabric-chip' + (fin.id === this.activeFabricId ? ' is-active' : '');
      btn.innerHTML = `<span class="fabric-dot" style="background:${fin.swatch}"></span><span>${fin.label}</span>`;
      btn.addEventListener('click', () => {
        this.activeFabricId = fin.id;
        this.fabricBtns.forEach((b, idx) => b.classList.toggle('is-active', idx === fin.id));
        if (this.onFabricChange) this.onFabricChange(fin.id);
      });
      this.fabricRowEl.appendChild(btn);
      return btn;
    });

    // V7: Move Raw 3W×H Luma VAT Inspector toggle directly into Demo 01's cloth options row!
    const vatBtn = document.createElement('button');
    vatBtn.type = 'button';
    vatBtn.className = 'fabric-chip fabric-chip--vat';
    vatBtn.innerHTML = `<span class="fabric-dot" style="background:#1ea4ff;box-shadow:0 0 6px #1ea4ff"></span><span>Original cloth recording</span>`;
    vatBtn.title = 'Inspect raw 3W×H grayscale luma Geometry Video stream & UV grid overlay';
    vatBtn.addEventListener('click', () => {
      if (this.onInspectToggle) this.onInspectToggle();
    });
    this.fabricRowEl.appendChild(vatBtn);
    this.vatToggleBtn = vatBtn;

    // V8: Live 15-minute incense burn readout + Relight chip (shown in Demo 04!)
    this.incenseRowEl = document.createElement('div');
    this.incenseRowEl.className = 'fabric-row';
    this.incenseRowEl.hidden = true;
    const burnBadge = document.createElement('span');
    burnBadge.className = 'fabric-chip';
    burnBadge.style.cursor = 'default';
    burnBadge.innerHTML = `<span class="fabric-dot" style="background:#ff6c22;box-shadow:0 0 6px #ff6c22"></span><span id="incense-timer-txt">BURN 15:00</span>`;
    const relightBtn = document.createElement('button');
    relightBtn.type = 'button';
    relightBtn.className = 'fabric-chip';
    relightBtn.innerHTML = `<span>RELIGHT STICK</span>`;
    relightBtn.title = 'Light a fresh 15-minute kyara sandalwood incense stick';
    relightBtn.addEventListener('click', () => {
      if (this.onRelightIncense) this.onRelightIncense();
    });
    this.incenseRowEl.appendChild(burnBadge);
    this.incenseRowEl.appendChild(relightBtn);
    this.fabricRowEl.insertAdjacentElement('afterend', this.incenseRowEl);
    this.incenseTimerEl = burnBadge.querySelector('#incense-timer-txt');
  }

  setLayoutMode(isMobile) {
    this.isMobile = true;
    this.paneEl.classList.toggle('is-mobile', true);
    this.paneEl.classList.toggle('is-expanded', this.mobileExpanded);
    if (this.sheetToggleBtn) {
      this.sheetToggleBtn.setAttribute('aria-expanded', this.mobileExpanded ? 'true' : 'false');
    }
  }

  setMobileExpanded(exp) {
    this.mobileExpanded = exp;
    this.paneEl.classList.toggle('is-expanded', this.isMobile && exp);
    if (this.sheetToggleBtn) {
      this.sheetToggleBtn.setAttribute('aria-expanded', exp ? 'true' : 'false');
      this.sheetToggleBtn.querySelector('.sheet-chevron').textContent = exp ? '▼' : '▲';
    }
  }

  presentDemo(demo, param) {
    this.showStone(null);
    this.currentDemo = demo;
    if (!this.isMobile) {
      this.slide.value = 0.25;
      this.slide.velocity = 1.8;
      this.slide.target = this.visible ? 1.0 : 0.0;
    } else {
      this.slide.value = 1.0;
      this.slide.target = this.visible ? 1.0 : 0.0;
    }

    this.codeEl.textContent = `${demo.code}   /   Sanctuary`;
    this.titleEl.textContent = demo.title;
    this.subtitleEl.textContent = demo.subtitle;
    this.summaryEl.textContent = demo.summary;
    this.whyEl.textContent = demo.whyItMatters;
    this.weirLabelEl.textContent = demo.weirLabel;

    if (this.fabricRowEl) {
      this.fabricRowEl.hidden = demo.id !== 'cloth';
    }
    if (this.incenseRowEl) {
      this.incenseRowEl.hidden = demo.id !== 'incense';
    }

    this.specsEl.innerHTML = demo.specs
      .map(
        (s) =>
          `<div class="spec-cell"><span class="spec-k">${s.k}</span><span class="spec-v">${s.v}</span></div>`
      )
      .join('');

    this.updateContextual(param);
  }

  setVisible(vis) {
    this.visible = vis;
    this.slide.target = vis ? 1.0 : 0.0;
    this.paneEl.setAttribute('aria-hidden', vis ? 'false' : 'true');
  }

  setInspectVisible(show) {
    this.pipEl.classList.toggle('is-open', show);
    this.pipEl.setAttribute('aria-hidden', show ? 'false' : 'true');
    if (this.vatToggleBtn) {
      this.vatToggleBtn.classList.toggle('is-active', show);
    }
  }

  updateIncenseStatus(remainingSec, isLit, stokeAmt) {
    if (!this.incenseTimerEl) return;
    if (!isLit) {
      this.incenseTimerEl.textContent = 'EXTINGUISHED · TAP RELIGHT';
      return;
    }
    const mins = Math.floor(remainingSec / 60);
    const secs = Math.floor(remainingSec % 60);
    const stokeTag = stokeAmt > 0.25 ? ' · STOKED' : '';
    this.incenseTimerEl.textContent = `BURN ${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}${stokeTag}`;
  }

  showStone(stone) {
    if (this.stone === stone) return;
    this.stone = stone;
    const demo = this.currentDemo;
    if (!demo) return;
    this.sheetToggleBtn.hidden = !!stone;
    this.paneEl.classList.toggle('is-weir', !!stone);
    this.codeEl.textContent = stone ? 'Water channel' : `${demo.code}   /   Sanctuary`;
    this.titleEl.textContent = stone || demo.title;
    this.weirLabelEl.textContent = stone ? 'Position' : demo.weirLabel;
  }

  updateContextual(param, stone = null) {
    if (!this.currentDemo) return;
    const pct = Math.round(param * 100);
    this.showStone(stone);
    if (stone || this.currentDemo.id!=='prism') this.weirReadoutEl.textContent = `${pct}%`;
    if (stone) return;

    const note = this.currentDemo.contextualNote(param);
    if (note !== this.lastContextText) {
      this.lastContextText = note;
      this.contextEl.textContent = note;
      this.contextEl.classList.remove('etch-flash');
      void this.contextEl.offsetWidth;
      this.contextEl.classList.add('etch-flash');
    }
  }

  update(dt, pointerNdcX, pointerNdcY) {
    const s = this.slide.step(dt);

    if (this.isMobile) {
      const yOff = (1.0 - s) * 90;
      this.paneEl.style.opacity = Math.max(0, Math.min(1, s * 1.15)).toFixed(3);
      this.paneEl.style.transform = `translate3d(0, ${yOff.toFixed(1)}px, 0)`;
      this.paneEl.style.pointerEvents = s > 0.5 ? 'auto' : 'none';
      return;
    }

    this.tiltY.target = pointerNdcX * -2.6;
    this.tiltX.target = pointerNdcY * 2.0;
    const tx = this.tiltX.step(dt);
    const ty = this.tiltY.step(dt);

    const offsetX = (1.0 - s) * 48;
    const opacity = Math.max(0, Math.min(1, s * 1.15));
    this.paneEl.style.opacity = opacity.toFixed(3);
    this.paneEl.style.transform = `perspective(1100px) translate3d(${offsetX.toFixed(1)}px, 0, 0) rotateX(${tx.toFixed(2)}deg) rotateY(${ty.toFixed(2)}deg)`;
    this.paneEl.style.pointerEvents = s > 0.5 ? 'auto' : 'none';

    const sheenX = 50 + pointerNdcX * 32;
    const sheenY = 30 - pointerNdcY * 24;
    this.paneEl.style.setProperty('--sheen-x', `${sheenX.toFixed(1)}%`);
    this.paneEl.style.setProperty('--sheen-y', `${sheenY.toFixed(1)}%`);
  }
}
