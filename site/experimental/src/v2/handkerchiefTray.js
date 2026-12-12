import { PRINTS, paintPrint } from './handkerchiefPrint.js';

export function createHandkerchiefTray(cloth, onSelect) {
  const tray = document.createElement('div');
  tray.id = 'handkerchief-tray';
  tray.hidden = true;
  tray.setAttribute('role', 'group');
  tray.setAttribute('aria-label', 'Handkerchief pattern');
  for (const [id, name] of PRINTS.entries()) {
    const button = document.createElement('button');
    button.type = 'button';
    button.title = name;
    button.setAttribute('aria-pressed', String(cloth.getPattern() === id));
    const sample = document.createElement('canvas');
    sample.width = sample.height = 64;
    sample.setAttribute('aria-hidden', 'true');
    paintPrint(sample, id, 0, true);
    button.append(sample, name);
    button.addEventListener('click', () => {
      if (cloth.getPattern() === id) return;
      cloth.setPattern(id);
      for (const item of tray.children) item.setAttribute('aria-pressed', String(item === button));
      onSelect?.();
    });
    tray.append(button);
  }
  document.body.append(tray);
  return tray;
}
