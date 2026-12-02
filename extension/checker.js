const el = id => document.getElementById(id);
const canvas = el('preview');
const ctx = canvas.getContext('2d', { willReadFrequently: true });
let image, region, key, tab;
let sampleTarget = 'foreground',
  saving = false;
let records = {};
const reports = globalThis.pageContrast?.reports;
reports.setup(el('copyFilter'));
const hex = rgb =>
  '#' +
  rgb
    .map(n => n.toString(16).padStart(2, '0'))
    .join('')
    .toUpperCase();
function drawOverview() {
  region = null;
  canvas.width = image.width;
  canvas.height = image.height;
  ctx.drawImage(image, 0, 0);
  el('back').hidden = true;
  el('instruction').textContent = 'Select an area to magnify, or enter a pixel position below.';
}
function render() {
  el('results').replaceChildren(
    ...Object.values(records).map(line => {
      const li = document.createElement('li');
      li.textContent = line;
      return li;
    })
  );
  el('copy').disabled = !Object.keys(records).length;
  el('copyTools').hidden = el('copy').disabled;
}
// Set on the Settings page (settings.js). Read here for Scan contrast, Compare
// Night sky (audit-popup.js) and the baseline. Manual measurements start at the
// same standard and can switch it in place (#manualLevel).
globalThis.contrastSettings = { level: 'AA', reuse: true };
function applySettings(stored) {
  const settings = globalThis.contrastSettings;
  if ('contrastLevel' in stored) {
    settings.level = stored.contrastLevel === 'AAA' ? 'AAA' : 'AA';
    // Manual measurements start at the Settings standard and can be switched in place.
    el('manualLevel').value = settings.level;
  }
  if ('reuseIdenticalChecks' in stored) settings.reuse = stored.reuseIdenticalChecks !== false;
  el('scanScope').textContent =
    'Checks text, controls and meaningful graphics at WCAG 2.2 ' +
    settings.level +
    (settings.reuse ? ', reusing identical measurements' : ', measuring every occurrence') +
    '. Change this in Settings.';
  updateMeasurement();
}
function displayBaseline(stored) {
  el('removeBaseline').hidden = !stored;
  el('baselineInfo').textContent = stored
    ? 'Saved normal baseline: ' +
      stored.rows.length +
      ' controls · ' +
      new Date(stored.time).toLocaleString()
    : 'Save a normal baseline on this page before comparing.';
}
chrome.storage.onChanged.addListener((changes, area) => {
  if (area === 'local' && tab && 'normal-' + tab.url in changes)
    displayBaseline(changes['normal-' + tab.url].newValue);
  if (area !== 'local' || !('contrastLevel' in changes || 'reuseIdenticalChecks' in changes))
    return;
  applySettings(
    Object.fromEntries(Object.entries(changes).map(([name, change]) => [name, change.newValue]))
  );
});
el('openSettings').onclick = () => chrome.runtime.openOptionsPage();
async function init() {
  [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  key = 'results-' + tab.id + '-' + tab.url;
  records = (await chrome.storage.session.get(key))[key] || {};
  const settings = await chrome.storage.local.get([
    'normal-' + tab.url,
    'reuseIdenticalChecks',
    'contrastLevel'
  ]);
  const stored = settings['normal-' + tab.url];
  applySettings({
    contrastLevel: settings.contrastLevel,
    reuseIdenticalChecks: settings.reuseIdenticalChecks
  });
  displayBaseline(stored);
  render();
}
const ready = init();
function updateMeasurement() {
  const kind = el('kind').value,
    level = el('manualLevel').value;
  const text = kind !== 'graphic';
  const thresholds = level === 'AAA' ? { normal: 7, large: 4.5 } : { normal: 4.5, large: 3 };
  const minimum = text ? thresholds[kind] : 3;
  const criterion = text ? (level === 'AAA' ? '1.4.6' : '1.4.3') : '1.4.11';
  const category = el('kind').selectedOptions[0].textContent;
  el('requirement').textContent =
    (kind === 'large' ? 'Use for text at least 24 CSS px, or 18⅔ CSS px when bold. ' : '') +
    'WCAG 2.2 ' +
    level +
    ' · SC ' +
    criterion +
    ' · Required ' +
    minimum +
    ':1';
  const colors = ['foreground', 'background'].map(id => {
    let value = el(id).value.trim().replace(/^#/, '');
    if (/^[a-f0-9]{3}$/i.test(value)) value = Array.from(value, c => c + c).join('');
    if (/^[a-f0-9]{6}$/i.test(value)) return value.match(/../g).map(c => parseInt(c, 16));
  });
  const valid = colors.every(Boolean);
  el('saveMeasurement').disabled = !valid;
  const invalidFields = ['foreground', 'background'].filter((id, i) => {
    const input = el(id),
      invalid = Boolean(input.value.trim() && !colors[i]);
    input.setAttribute('aria-invalid', String(invalid));
    return invalid;
  });
  if (!valid) {
    el('pairResult').textContent = invalidFields.length
      ? 'Enter a three- or six-digit hex color for ' +
        invalidFields.join(' and ') +
        ', such as #369 or #336699.'
      : '';
    return;
  }
  const ratio = globalThis.pageContrast.color.ratio(colors[0], colors[1]);
  const status = ratio >= minimum ? 'Pass' : 'Fail';
  el('pairResult').textContent =
    status + ' · ' + ratio.toFixed(3) + ':1 · Required ' + minimum + ':1';
  return (
    category +
    ' | ' +
    colors.map(hex).join(' on ') +
    ' | ' +
    ratio.toFixed(3) +
    ':1 | ' +
    status +
    ' (required ' +
    minimum +
    ':1, WCAG 2.2 ' +
    level +
    ', SC ' +
    criterion +
    ')'
  );
}
el('kind').onchange = el('manualLevel').onchange = updateMeasurement;
for (const id of ['foreground', 'background']) el(id).oninput = updateMeasurement;
el('saveMeasurement').onclick = async () => {
  await ready;
  const measurement = updateMeasurement();
  if (!measurement || saving) return;
  saving = true;
  try {
    const name = el('label').value.trim();
    const next = {
      ...records,
      [crypto.randomUUID()]: 'Manual · ' + (name ? name + ' · ' : '') + measurement
    };
    await chrome.storage.session.set({ [key]: next });
    records = next;
    render();
    for (const id of ['foreground', 'background', 'label']) el(id).value = '';
    sampleTarget = 'foreground';
    if (image) drawOverview();
    updateMeasurement();
    el('status').textContent = 'Measurement saved.';
  } catch (error) {
    el('status').textContent = 'Could not save the measurement. ' + error.message;
  } finally {
    saving = false;
  }
};
el('capture').onclick = async () => {
  await ready;
  const button = el('capture');
  button.disabled = true;
  let documentId;
  try {
    // Hide our scan overlay for the bitmap. Restore it even if the popup is closed.
    const [frame] = await chrome.scripting.executeScript({
      target: { tabId: tab.id },
      func: async () => {
        globalThis.wcagPanel?.close();
        const overlay = globalThis.pageContrast?.overlay;
        if (!overlay?.isConnected) return;
        overlay.style.setProperty('display', 'none', 'important');
        setTimeout(() => overlay.style.removeProperty('display'), 2500);
        await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
      }
    });
    documentId = frame.documentId;
    if (!(await chrome.tabs.get(tab.id)).active)
      throw new Error('Reopen the extension on the page to measure.');
    const src = await withCaptureWindow(tab, () =>
      chrome.tabs.captureVisibleTab(tab.windowId, { format: 'png' })
    );
    const next = new Image();
    next.src = src;
    await next.decode();
    if (!(await chrome.tabs.get(tab.id)).active)
      throw new Error('The active tab changed. Capture the page again.');
    image = next;
    el('pixelX').max = String(image.width - 1);
    el('pixelY').max = String(image.height - 1);
    el('pixelX').value = el('pixelY').value = '0';
    el('pixelRange').textContent =
      'Use original image coordinates, starting at the top left. Columns 0–' +
      (image.width - 1) +
      ', rows 0–' +
      (image.height - 1) +
      '.';
    sampleTarget = 'foreground';
    el('foreground').value = el('background').value = '';
    updateMeasurement();
    drawOverview();
    el('selection').hidden = false;
    el('status').textContent = '';
  } catch (error) {
    el('status').textContent =
      'Could not capture this page. You can enter hex colors below. ' + error.message;
  } finally {
    if (documentId)
      await chrome.scripting
        .executeScript({
          target: { tabId: tab.id, documentIds: [documentId] },
          func: () => globalThis.pageContrast?.overlay?.style.removeProperty('display')
        })
        // The page may have navigated away; there is no overlay left to restore.
        .catch(() => {});
    button.disabled = false;
  }
};
el('back').onclick = () => {
  drawOverview();
  el('magnifyPixel').focus();
};
function magnifyAt(x, y) {
  const w = Math.min(96, image.width),
    h = Math.min(44, image.height);
  region = {
    x: Math.max(0, Math.min(x - Math.floor(w / 2), image.width - w)),
    y: Math.max(0, Math.min(y - Math.floor(h / 2), image.height - h))
  };
  canvas.width = w * 5;
  canvas.height = h * 5;
  ctx.imageSmoothingEnabled = false;
  ctx.drawImage(image, region.x, region.y, w, h, 0, 0, canvas.width, canvas.height);
  el('back').hidden = false;
  el('instruction').textContent =
    'Area magnified. Select a ' + sampleTarget + ' pixel, or enter its original coordinates.';
}
function sampleColor(color) {
  el(sampleTarget).value = color;
  if (sampleTarget === 'foreground') {
    sampleTarget = 'background';
    el('background').value = '';
    el('instruction').textContent =
      'Foreground ' + color + ' sampled. Choose the adjacent background.';
  } else {
    sampleTarget = 'foreground';
    el('instruction').textContent =
      'Background ' +
      color +
      ' sampled. Save this pair, edit the colors, or choose a new foreground.';
  }
  updateMeasurement();
}
canvas.onclick = event => {
  if (!image) return;
  const rect = canvas.getBoundingClientRect();
  const x = Math.min(
    canvas.width - 1,
    Math.floor(((event.clientX - rect.left) * canvas.width) / rect.width)
  );
  const y = Math.min(
    canvas.height - 1,
    Math.floor(((event.clientY - rect.top) * canvas.height) / rect.height)
  );
  el('pixelX').value = String(region ? region.x + Math.floor(x / 5) : x);
  el('pixelY').value = String(region ? region.y + Math.floor(y / 5) : y);
  if (!region) {
    magnifyAt(x, y);
    return;
  }
  sampleColor(hex([...ctx.getImageData(x, y, 1, 1).data].slice(0, 3)));
};
function pixelPosition() {
  if (!image) return;
  for (const input of [el('pixelX'), el('pixelY')]) {
    if (!input.reportValidity()) {
      input.focus();
      return;
    }
  }
  return [el('pixelX').valueAsNumber, el('pixelY').valueAsNumber];
}
el('magnifyPixel').onclick = () => {
  const position = pixelPosition();
  if (position) magnifyAt(...position);
};
el('samplePixel').onclick = () => {
  const position = pixelPosition();
  if (!position) return;
  const pixel = new OffscreenCanvas(1, 1).getContext('2d');
  pixel.drawImage(image, ...position, 1, 1, 0, 0, 1, 1);
  sampleColor(hex([...pixel.getImageData(0, 0, 1, 1).data].slice(0, 3)));
};
el('copyAgentPrompt').onclick = async () => {
  try {
    await navigator.clipboard.writeText(el('agentPrompt').textContent);
    el('agentPromptStatus').textContent =
      'Prompt copied. Replace [page URL] with the page you want checked.';
  } catch {
    el('agentPromptStatus').textContent = 'Select the prompt above and copy it manually.';
  }
};
el('copy').onclick = async () => {
  try {
    const report = reports.format('', [], Object.values(records), el('copyFilter').value);
    if (!report) {
      el('status').textContent = 'No matching results to copy.';
      return;
    }
    await navigator.clipboard.writeText(report);
    el('status').textContent = 'Results copied.';
  } catch {
    el('status').textContent = 'Select the result text and copy it manually.';
  }
};

// Called by audit-popup.js after checking page access and acquiring the tab's
// scan lock. The baseline records each control's identity, state and visual
// cues in normal colors; Compare Night sky runs in audit-worker.js against it.
globalThis.saveBaseline = async function (documentId) {
  const target = { tabId: tab.id, documentIds: [documentId] };
  const baselineKey = 'normal-' + tab.url;
  const { reuse, level } = globalThis.contrastSettings;
  await chrome.scripting.executeScript({
    target,
    files: ['language.js', 'comparison.js', ...(reuse ? ['reuse.js'] : [])]
  });
  const [setup] = await chrome.scripting.executeScript({
    target,
    func: (url, reuse, level) => {
      // Close the results panel and boxes so their badges are not read as controls.
      globalThis.wcagPanel?.close();
      globalThis.pageContrast?.cleanup?.();
      if (location.href !== url) return 'Page changed. Reopen the extension.';
      if (matchMedia('(forced-colors: active)').matches)
        return 'Turn off the Windows contrast theme before saving a normal baseline.';
      globalThis.pageContrast ??= {};
      globalThis.pageContrast.scanInput = { options: { mode: 'baseline', reuse, level } };
      return true;
    },
    args: [tab.url, reuse, level]
  });
  if (setup?.result !== true)
    throw new Error(setup?.result || 'Reopen the extension on this page.');
  const [frame] = await injectContrastScan(target);
  if (!Array.isArray(frame?.result)) throw new Error('Could not read the page.');
  await chrome.storage.local.set({ [baselineKey]: { time: Date.now(), rows: frame.result } });
  el('themeStatus').textContent = '';
};
