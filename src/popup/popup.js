import { ENGINE_OPTIONS, STYLE_OPTIONS } from '../shared/constants.js';
import { getSettings, saveSettings, setDomainRule, normalizeDomain } from '../shared/storage.js';

const els = {
  btnOptions: document.getElementById('btn-options'),
  btnToggle: document.getElementById('btn-toggle-translate'),
  toggleLabel: document.getElementById('toggle-btn-label'),
  pageStatus: document.getElementById('page-status'),
  segDirection: document.getElementById('seg-direction'),
  segMode: document.getElementById('seg-mode'),
  selEngine: document.getElementById('sel-engine'),
  selStyle: document.getElementById('sel-style'),
  engineWarning: document.getElementById('engine-warning'),
  engineWarningText: document.getElementById('engine-warning-text'),
  btnGoConfig: document.getElementById('btn-go-config'),
  chkFab: document.getElementById('chk-fab'),
  chkSelection: document.getElementById('chk-selection'),
  domainBar: document.getElementById('domain-bar'),
  domainName: document.getElementById('domain-name'),
  btnAlways: document.getElementById('btn-always'),
  btnNever: document.getElementById('btn-never')
};

let activeTab = null;
let currentDomain = '';
let currentSettings = null;
let isPageTranslating = false;

function populateSelects() {
  els.selEngine.innerHTML = ENGINE_OPTIONS.map(
    (e) => `<option value="${e.id}">${e.shortName}</option>`
  ).join('');

  els.selStyle.innerHTML = STYLE_OPTIONS.map(
    (s) => `<option value="${s.id}">${s.name}</option>`
  ).join('');
}

function setSegmentedActive(container, value) {
  for (const btn of container.querySelectorAll('button')) {
    btn.classList.toggle('active', btn.dataset.value === value);
  }
}

function updateEngineWarning(settings) {
  let msg = '';
  if (settings.engine === 'openai') {
    const isLocal = /^https?:\/\/(localhost|127\.0\.0\.1)/i.test(settings.openai?.baseUrl || '');
    if (!isLocal && !settings.openai?.apiKey?.trim()) {
      msg = 'AI 大模型尚未填写 API Key';
    }
  } else if (settings.engine === 'deepl') {
    if (!settings.deepl?.apiKey?.trim()) {
      msg = 'DeepL 尚未填写 API Key';
    }
  }

  if (msg) {
    els.engineWarningText.textContent = msg;
    els.engineWarning.classList.remove('hidden');
  } else {
    els.engineWarning.classList.add('hidden');
  }
}

function updateDomainUI(settings) {
  if (!currentDomain) {
    els.domainName.textContent = '不可用页面';
    els.btnAlways.disabled = true;
    els.btnNever.disabled = true;
    return;
  }
  els.domainName.textContent = currentDomain;
  els.btnAlways.disabled = false;
  els.btnNever.disabled = false;

  const isAlways = settings.alwaysTranslateDomains.includes(currentDomain);
  const isNever = settings.neverTranslateDomains.includes(currentDomain);
  els.btnAlways.classList.toggle('active-always', isAlways);
  els.btnNever.classList.toggle('active-never', isNever);
}

function updateToggleButton(translating, extraInfo = '') {
  isPageTranslating = Boolean(translating);
  els.btnToggle.classList.toggle('is-active', isPageTranslating);
  els.toggleLabel.textContent = isPageTranslating ? '恢复原文（关闭翻译）' : '翻译当前网页';
  if (extraInfo) {
    els.pageStatus.textContent = extraInfo;
  }
}

function applySettingsToUI(settings) {
  currentSettings = settings;
  setSegmentedActive(els.segDirection, settings.direction);
  setSegmentedActive(els.segMode, settings.displayMode);
  els.selEngine.value = settings.engine;
  els.selStyle.value = settings.translationStyle;
  els.chkFab.checked = Boolean(settings.showFloatingBall);
  els.chkSelection.checked = Boolean(settings.enableSelectionTranslate);
  updateEngineWarning(settings);
  updateDomainUI(settings);
}

async function sendToActiveTab(message) {
  if (!activeTab?.id) return null;
  try {
    return await chrome.tabs.sendMessage(activeTab.id, message);
  } catch {
    return null;
  }
}

async function updateSetting(partial) {
  const next = await saveSettings(partial);
  applySettingsToUI(next);
  await sendToActiveTab({ type: 'SETTINGS_UPDATED', settings: next });
}

async function refreshTabState() {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  activeTab = tab || null;

  if (!tab || !tab.url || !/^https?:\/\//i.test(tab.url)) {
    els.btnToggle.disabled = true;
    els.pageStatus.textContent = '当前页面不支持翻译（仅支持 http/https 网页）';
    currentDomain = '';
    updateDomainUI(currentSettings);
    return;
  }

  currentDomain = normalizeDomain(tab.url);
  updateDomainUI(currentSettings);

  const resp = await sendToActiveTab({ type: 'GET_PAGE_STATE' });
  if (!resp || !resp.ok) {
    els.btnToggle.disabled = true;
    els.pageStatus.textContent = '请刷新当前网页后再启用译境';
    return;
  }

  els.btnToggle.disabled = false;
  if (resp.isTranslating) {
    const modeLabel = resp.displayMode === 'only-translation' ? '仅译文' : '双语对照';
    updateToggleButton(true, `已开启 · 已译 ${resp.translatedCount}/${resp.totalTracked} 段 · ${modeLabel}`);
  } else {
    updateToggleButton(false, '悬停段落按 Alt 可单段翻译，划词可即时查译');
  }
}

function bindEvents() {
  const openOpts = () => chrome.runtime.openOptionsPage();
  els.btnOptions.addEventListener('click', openOpts);
  els.btnGoConfig.addEventListener('click', openOpts);

  els.btnToggle.addEventListener('click', async () => {
    const resp = await sendToActiveTab({ type: 'TOGGLE_PAGE_TRANSLATE' });
    if (resp && resp.ok) {
      updateToggleButton(
        resp.isTranslating,
        resp.isTranslating ? '正在沉浸式翻译当前页面...' : '已恢复网页原文'
      );
    }
  });

  els.segDirection.addEventListener('click', (e) => {
    const btn = e.target.closest('button[data-value]');
    if (!btn) return;
    updateSetting({ direction: btn.dataset.value });
  });

  els.segMode.addEventListener('click', (e) => {
    const btn = e.target.closest('button[data-value]');
    if (!btn) return;
    updateSetting({ displayMode: btn.dataset.value });
  });

  els.selEngine.addEventListener('change', () => {
    updateSetting({ engine: els.selEngine.value });
  });

  els.selStyle.addEventListener('change', () => {
    updateSetting({ translationStyle: els.selStyle.value });
  });

  els.chkFab.addEventListener('change', () => {
    updateSetting({ showFloatingBall: els.chkFab.checked });
  });

  els.chkSelection.addEventListener('change', () => {
    updateSetting({ enableSelectionTranslate: els.chkSelection.checked });
  });

  els.btnAlways.addEventListener('click', async () => {
    if (!currentDomain) return;
    const isAlready = currentSettings.alwaysTranslateDomains.includes(currentDomain);
    const next = await setDomainRule(currentDomain, isAlready ? 'none' : 'always');
    applySettingsToUI(next);
    if (!isAlready && !isPageTranslating) {
      await sendToActiveTab({ type: 'START_PAGE_TRANSLATE' });
      updateToggleButton(true, `已开启 ${currentDomain} 自动翻译`);
    }
  });

  els.btnNever.addEventListener('click', async () => {
    if (!currentDomain) return;
    const isAlready = currentSettings.neverTranslateDomains.includes(currentDomain);
    const next = await setDomainRule(currentDomain, isAlready ? 'none' : 'never');
    applySettingsToUI(next);
    if (!isAlready && isPageTranslating) {
      await sendToActiveTab({ type: 'STOP_PAGE_TRANSLATE' });
      updateToggleButton(false, `已将 ${currentDomain} 加入永不翻译列表`);
    }
  });
}

async function init() {
  populateSelects();
  const settings = await getSettings();
  applySettingsToUI(settings);
  bindEvents();
  await refreshTabState();
}

init();
