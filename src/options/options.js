import {
  DEFAULT_SETTINGS,
  ENGINE_OPTIONS,
  OPENAI_PRESETS,
  STYLE_OPTIONS
} from '../shared/constants.js';
import { getSettings, saveSettings, normalizeDomain } from '../shared/storage.js';

const PRESET_COLORS = [
  '#3b82f6', // Blue
  '#6366f1', // Indigo
  '#0ea5e9', // Sky
  '#10b981', // Emerald
  '#f59e0b', // Amber
  '#ec4899', // Pink
  '#64748b'  // Slate
];

const els = {
  saveIndicator: document.getElementById('save-indicator'),
  engineCards: document.getElementById('engine-cards'),
  panelOpenAI: document.getElementById('panel-openai'),
  panelDeepL: document.getElementById('panel-deepl'),
  presetChips: document.getElementById('preset-chips'),
  openaiUrl: document.getElementById('openai-url'),
  openaiKey: document.getElementById('openai-key'),
  btnToggleKey: document.getElementById('btn-toggle-key'),
  openaiModel: document.getElementById('openai-model'),
  openaiPromptStyle: document.getElementById('openai-prompt-style'),
  openaiCustomPrompt: document.getElementById('openai-custom-prompt'),
  concurrency: document.getElementById('concurrency'),
  concurrencyVal: document.getElementById('concurrency-val'),
  deeplKey: document.getElementById('deepl-key'),
  btnTestEngine: document.getElementById('btn-test-engine'),
  testResult: document.getElementById('test-result'),

  optDirection: document.getElementById('opt-direction'),
  optMode: document.getElementById('opt-mode'),
  optStyle: document.getElementById('opt-style'),
  optScope: document.getElementById('opt-scope'),
  colorSwatches: document.getElementById('color-swatches'),
  optAccentColor: document.getElementById('opt-accent-color'),
  livePreview: document.getElementById('live-preview'),

  optFab: document.getElementById('opt-fab'),
  optSelection: document.getElementById('opt-selection'),
  optSelectionMode: document.getElementById('opt-selection-mode'),
  optHoverHotkey: document.getElementById('opt-hover-hotkey'),
  btnChromeShortcuts: document.getElementById('btn-chrome-shortcuts'),

  inputAlways: document.getElementById('input-always-domain'),
  btnAddAlways: document.getElementById('btn-add-always'),
  listAlways: document.getElementById('list-always'),
  inputNever: document.getElementById('input-never-domain'),
  btnAddNever: document.getElementById('btn-add-never'),
  listNever: document.getElementById('list-never'),
  btnClearCache: document.getElementById('btn-clear-cache'),
  btnResetAll: document.getElementById('btn-reset-all')
};

let currentSettings = null;
let saveTimer = null;

function flashSaved(text = '已自动保存') {
  els.saveIndicator.textContent = text;
  els.saveIndicator.style.opacity = '1';
  if (saveTimer) clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    els.saveIndicator.textContent = '已同步';
  }, 1500);
}

function renderEngineCards(selectedEngine) {
  els.engineCards.innerHTML = ENGINE_OPTIONS.map(
    (eng) => `
    <button type="button" class="engine-card ${eng.id === selectedEngine ? 'selected' : ''}" data-engine="${eng.id}">
      <strong>${eng.name}</strong>
      <span>${eng.description}</span>
    </button>
  `
  ).join('');

  els.panelOpenAI.classList.toggle('hidden', selectedEngine !== 'openai');
  els.panelDeepL.classList.toggle('hidden', selectedEngine !== 'deepl');
}

function renderPresetChips() {
  els.presetChips.innerHTML = OPENAI_PRESETS.map(
    (p) => `<button type="button" class="preset-chip" data-preset="${p.id}">${p.name}</button>`
  ).join('');
}

function renderStyleSelect() {
  els.optStyle.innerHTML = STYLE_OPTIONS.map(
    (s) => `<option value="${s.id}">${s.name} — ${s.description}</option>`
  ).join('');
}

function renderColorSwatches(activeColor) {
  els.colorSwatches.innerHTML = PRESET_COLORS.map(
    (color) => `
    <button
      type="button"
      class="swatch ${color.toLowerCase() === (activeColor || '').toLowerCase() ? 'active' : ''}"
      style="background:${color}"
      data-color="${color}"
      title="${color}"
    ></button>
  `
  ).join('');
}

function updateLivePreview(settings) {
  els.livePreview.setAttribute('data-style', settings.translationStyle);
  els.livePreview.setAttribute('data-mode', settings.displayMode);
  els.livePreview.style.setProperty('--preview-accent', settings.accentColor || '#3b82f6');
}

function renderDomainList(ul, domains, listType) {
  if (!domains || domains.length === 0) {
    ul.innerHTML = '<li class="empty-hint">暂无配置站点</li>';
    return;
  }
  ul.innerHTML = domains
    .map(
      (d) => `
      <li class="domain-item">
        <span>${d}</span>
        <button type="button" data-remove="${d}" data-type="${listType}" title="移除">✕</button>
      </li>
    `
    )
    .join('');
}

function syncFormWithSettings(settings) {
  currentSettings = settings;
  renderEngineCards(settings.engine);

  els.openaiUrl.value = settings.openai.baseUrl || '';
  els.openaiKey.value = settings.openai.apiKey || '';
  els.openaiModel.value = settings.openai.model || '';
  els.openaiPromptStyle.value = settings.openai.promptStyle || 'natural';
  els.openaiCustomPrompt.value = settings.openai.customPrompt || '';
  els.concurrency.value = String(settings.concurrency || 3);
  els.concurrencyVal.textContent = String(settings.concurrency || 3);
  els.deeplKey.value = settings.deepl.apiKey || '';

  els.optDirection.value = settings.direction;
  els.optMode.value = settings.displayMode;
  els.optStyle.value = settings.translationStyle;
  els.optScope.value = settings.scope;
  els.optAccentColor.value = settings.accentColor || '#3b82f6';
  renderColorSwatches(settings.accentColor);
  updateLivePreview(settings);

  els.optFab.checked = Boolean(settings.showFloatingBall);
  els.optSelection.checked = Boolean(settings.enableSelectionTranslate);
  els.optSelectionMode.value = settings.selectionTriggerMode || 'icon';
  els.optHoverHotkey.value = settings.hoverHotkey || 'Alt';

  renderDomainList(els.listAlways, settings.alwaysTranslateDomains, 'always');
  renderDomainList(els.listNever, settings.neverTranslateDomains, 'never');
}

async function persist(partial) {
  const next = await saveSettings(partial);
  currentSettings = next;
  updateLivePreview(next);
  flashSaved();
}

function bindEvents() {
  // Sidebar navigation highlight
  document.querySelectorAll('.nav-item').forEach((link) => {
    link.addEventListener('click', () => {
      document.querySelectorAll('.nav-item').forEach((l) => l.classList.remove('active'));
      link.classList.add('active');
    });
  });

  // Engine selection
  els.engineCards.addEventListener('click', (e) => {
    const card = e.target.closest('.engine-card[data-engine]');
    if (!card) return;
    const engine = card.dataset.engine;
    renderEngineCards(engine);
    persist({ engine });
  });

  // OpenAI presets
  els.presetChips.addEventListener('click', (e) => {
    const chip = e.target.closest('.preset-chip[data-preset]');
    if (!chip) return;
    const preset = OPENAI_PRESETS.find((p) => p.id === chip.dataset.preset);
    if (!preset) return;
    els.openaiUrl.value = preset.baseUrl;
    els.openaiModel.value = preset.model;
    persist({
      openai: {
        baseUrl: preset.baseUrl,
        model: preset.model
      }
    });
  });

  els.btnToggleKey.addEventListener('click', () => {
    const hidden = els.openaiKey.type === 'password';
    els.openaiKey.type = hidden ? 'text' : 'password';
    els.btnToggleKey.textContent = hidden ? '隐藏' : '显示';
  });

  // Debounced text input persistence
  let debounceTimer = null;
  const persistDebounced = (fn) => {
    if (debounceTimer) clearTimeout(debounceTimer);
    debounceTimer = setTimeout(fn, 300);
  };

  const syncOpenAIFields = () =>
    persist({
      openai: {
        baseUrl: els.openaiUrl.value.trim(),
        apiKey: els.openaiKey.value.trim(),
        model: els.openaiModel.value.trim(),
        promptStyle: els.openaiPromptStyle.value,
        customPrompt: els.openaiCustomPrompt.value.trim()
      }
    });

  [els.openaiUrl, els.openaiKey, els.openaiModel, els.openaiCustomPrompt].forEach((input) => {
    input.addEventListener('input', () => persistDebounced(syncOpenAIFields));
  });
  els.openaiPromptStyle.addEventListener('change', syncOpenAIFields);

  els.concurrency.addEventListener('input', () => {
    els.concurrencyVal.textContent = els.concurrency.value;
    persist({ concurrency: Number(els.concurrency.value) });
  });

  els.deeplKey.addEventListener('input', () => {
    persistDebounced(() => persist({ deepl: { apiKey: els.deeplKey.value.trim() } }));
  });

  // Test current engine button
  els.btnTestEngine.addEventListener('click', async () => {
    els.btnTestEngine.disabled = true;
    els.btnTestEngine.textContent = '正在测试...';
    els.testResult.className = 'test-result';
    els.testResult.textContent = '正在发送测试句子到翻译引擎，请稍候...';

    const latest = await getSettings();
    chrome.runtime.sendMessage(
      {
        type: 'TEST_ENGINE',
        settings: latest,
        sampleText: 'Immersive bilingual reading helps you understand the world faster.'
      },
      (resp) => {
        els.btnTestEngine.disabled = false;
        els.btnTestEngine.textContent = '测试当前引擎';

        if (chrome.runtime.lastError || !resp || !resp.ok) {
          els.testResult.className = 'test-result err';
          els.testResult.textContent = `测试失败：${resp?.error || chrome.runtime.lastError?.message || '未知错误'}`;
          return;
        }
        els.testResult.className = 'test-result ok';
        els.testResult.innerHTML = `<strong>连接成功（耗时 ${resp.elapsedMs} ms）</strong><br/>原文：Immersive bilingual reading helps you understand the world faster.<br/>译文：${escapeHtml(resp.translatedText)}`;
      }
    );
  });

  // Style & display controls
  els.optDirection.addEventListener('change', () => persist({ direction: els.optDirection.value }));
  els.optMode.addEventListener('change', () => persist({ displayMode: els.optMode.value }));
  els.optStyle.addEventListener('change', () => persist({ translationStyle: els.optStyle.value }));
  els.optScope.addEventListener('change', () => persist({ scope: els.optScope.value }));

  els.colorSwatches.addEventListener('click', (e) => {
    const sw = e.target.closest('.swatch[data-color]');
    if (!sw) return;
    const color = sw.dataset.color;
    els.optAccentColor.value = color;
    renderColorSwatches(color);
    persist({ accentColor: color });
  });

  els.optAccentColor.addEventListener('input', () => {
    const color = els.optAccentColor.value;
    renderColorSwatches(color);
    persistDebounced(() => persist({ accentColor: color }));
  });

  // Interaction controls
  els.optFab.addEventListener('change', () => persist({ showFloatingBall: els.optFab.checked }));
  els.optSelection.addEventListener('change', () =>
    persist({ enableSelectionTranslate: els.optSelection.checked })
  );
  els.optSelectionMode.addEventListener('change', () =>
    persist({ selectionTriggerMode: els.optSelectionMode.value })
  );
  els.optHoverHotkey.addEventListener('change', () =>
    persist({ hoverHotkey: els.optHoverHotkey.value })
  );

  els.btnChromeShortcuts.addEventListener('click', () => {
    chrome.tabs.create({ url: 'chrome://extensions/shortcuts' });
  });

  // Domain rules
  async function addDomain(type, inputEl) {
    const domain = normalizeDomain(inputEl.value);
    if (!domain) return;
    inputEl.value = '';
    const always = currentSettings.alwaysTranslateDomains.filter((d) => d !== domain);
    const never = currentSettings.neverTranslateDomains.filter((d) => d !== domain);
    if (type === 'always') always.push(domain);
    if (type === 'never') never.push(domain);
    const next = await saveSettings({
      alwaysTranslateDomains: always,
      neverTranslateDomains: never
    });
    syncFormWithSettings(next);
    flashSaved();
  }

  els.btnAddAlways.addEventListener('click', () => addDomain('always', els.inputAlways));
  els.btnAddNever.addEventListener('click', () => addDomain('never', els.inputNever));
  els.inputAlways.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') addDomain('always', els.inputAlways);
  });
  els.inputNever.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') addDomain('never', els.inputNever);
  });

  const handleRemove = async (e) => {
    const btn = e.target.closest('button[data-remove]');
    if (!btn) return;
    const domain = btn.dataset.remove;
    const always = currentSettings.alwaysTranslateDomains.filter((d) => d !== domain);
    const never = currentSettings.neverTranslateDomains.filter((d) => d !== domain);
    const next = await saveSettings({
      alwaysTranslateDomains: always,
      neverTranslateDomains: never
    });
    syncFormWithSettings(next);
    flashSaved();
  };
  els.listAlways.addEventListener('click', handleRemove);
  els.listNever.addEventListener('click', handleRemove);

  // Maintenance
  els.btnClearCache.addEventListener('click', () => {
    chrome.runtime.sendMessage({ type: 'CLEAR_CACHE' }, () => {
      flashSaved('已清空缓存');
    });
  });

  els.btnResetAll.addEventListener('click', async () => {
    if (!confirm('确定要恢复所有默认设置吗？（已配置的 API Key 和站点规则将被清空）')) {
      return;
    }
    const next = await saveSettings(structuredClone(DEFAULT_SETTINGS));
    syncFormWithSettings(next);
    flashSaved('已恢复默认设置');
  });
}

function escapeHtml(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

async function init() {
  renderPresetChips();
  renderStyleSelect();
  const settings = await getSettings();
  syncFormWithSettings(settings);
  bindEvents();
}

init();
