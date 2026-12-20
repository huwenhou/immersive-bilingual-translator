/**
 * Content-script shared defaults & chrome.storage helper.
 * Classic script (attaches to globalThis.__IBT__.defaults) for MV3 content_scripts compatibility.
 */
(function (root) {
  const STORAGE_KEY = 'ibt_settings_v1';

  const DEFAULT_SETTINGS = {
    direction: 'auto',
    engine: 'google',
    displayMode: 'bilingual',
    translationStyle: 'border-left',
    accentColor: '#3b82f6',
    scope: 'smart',
    showFloatingBall: true,
    floatingBallTop: 55,
    enableSelectionTranslate: true,
    selectionTriggerMode: 'icon',
    hoverHotkey: 'Alt',
    concurrency: 3,
    openai: {
      baseUrl: 'https://api.deepseek.com/v1/chat/completions',
      apiKey: '',
      model: 'deepseek-chat',
      promptStyle: 'natural',
      customPrompt: ''
    },
    deepl: {
      apiKey: ''
    },
    alwaysTranslateDomains: [],
    neverTranslateDomains: []
  };

  function mergeSettings(stored) {
    if (!stored || typeof stored !== 'object') {
      return JSON.parse(JSON.stringify(DEFAULT_SETTINGS));
    }
    return {
      ...DEFAULT_SETTINGS,
      ...stored,
      openai: {
        ...DEFAULT_SETTINGS.openai,
        ...(stored.openai || {})
      },
      deepl: {
        ...DEFAULT_SETTINGS.deepl,
        ...(stored.deepl || {})
      },
      alwaysTranslateDomains: Array.isArray(stored.alwaysTranslateDomains)
        ? stored.alwaysTranslateDomains
        : [],
      neverTranslateDomains: Array.isArray(stored.neverTranslateDomains)
        ? stored.neverTranslateDomains
        : []
    };
  }

  function normalizeDomain(urlOrHost) {
    if (!urlOrHost) return '';
    try {
      const host = urlOrHost.includes('://') ? new URL(urlOrHost).hostname : urlOrHost;
      return host.toLowerCase().replace(/^www\./, '').trim();
    } catch {
      return String(urlOrHost).toLowerCase().replace(/^www\./, '').trim();
    }
  }

  async function loadSettings() {
    try {
      if (typeof chrome !== 'undefined' && chrome.storage?.sync) {
        const result = await chrome.storage.sync.get(STORAGE_KEY);
        return mergeSettings(result[STORAGE_KEY]);
      }
    } catch {
      // ignore
    }
    return mergeSettings(null);
  }

  async function persistSettings(partial) {
    const current = await loadSettings();
    const next = mergeSettings({
      ...current,
      ...partial,
      openai: {
        ...current.openai,
        ...(partial.openai || {})
      },
      deepl: {
        ...current.deepl,
        ...(partial.deepl || {})
      }
    });
    if (typeof chrome !== 'undefined' && chrome.storage?.sync) {
      await chrome.storage.sync.set({ [STORAGE_KEY]: next });
    }
    return next;
  }

  const api = {
    STORAGE_KEY,
    DEFAULT_SETTINGS,
    mergeSettings,
    normalizeDomain,
    loadSettings,
    persistSettings
  };

  root.__IBT__ = root.__IBT__ || {};
  root.__IBT__.defaults = api;

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;
  }
})(typeof globalThis !== 'undefined' ? globalThis : window);
