import assert from 'node:assert/strict';
import { DEMOS } from '../site/experimental/src/ui/demos.js';
import { GlassPaneController } from '../site/experimental/src/ui/glassPanes.js';

const classList = { toggle() {}, add() {}, remove() {} };
for (const demo of DEMOS) {
  const pane = Object.assign(Object.create(GlassPaneController.prototype), {
    paneEl: { classList }, sheetToggleBtn: {}, codeEl: {}, titleEl: {}, weirReadoutEl: {},
    weirLabelEl: {}, contextEl: { classList }, currentDemo: demo,
  });
  pane.updateContextual(.427, 'River stone');
  assert.equal(pane.sheetToggleBtn.hidden, true);
  assert.equal(pane.codeEl.textContent, 'Water channel');
  assert.equal(pane.titleEl.textContent, 'River stone');
  assert.equal(pane.weirLabelEl.textContent, 'Position');
  assert.equal(pane.weirReadoutEl.textContent, '43%');
  pane.updateContextual(.6, 'Jade boat');
  assert.equal(pane.titleEl.textContent, 'Jade boat');
  pane.updateContextual(.3);
  assert.equal(pane.currentDemo, demo);
  assert.equal(pane.sheetToggleBtn.hidden, false);
  assert.equal(pane.titleEl.textContent, demo.title);
  assert.equal(pane.weirLabelEl.textContent, demo.weirLabel);
}
console.log('Weir controls restore the selected drawer across all four demos.');
