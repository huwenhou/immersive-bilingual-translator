/**
 * Main Content Script Orchestrator
 * Coordinates viewport-first lazy translation (IntersectionObserver),
 * dynamic SPA tracking (MutationObserver), batching & concurrency queue,
 * Alt+Hover single-paragraph translation, selection translation, and popup/background commands.
 */
(function (root) {
  if (root.__IBT_CONTENT_INITIALIZED__) return;
  root.__IBT_CONTENT_INITIALIZED__ = true;

  const { defaults, langDetect, dom, widgets } = root.__IBT__;

  const state = {
    settings: defaults.mergeSettings(null),
    isTranslating: false,
    pagePrimaryLang: 'en',
    activeRequests: 0,
    translatedCount: 0,
    errorCount: 0,
    // Map<Element, { el, text, excludeNestedBlocks, sourceLang, targetLang, wrapper, status }>
    trackedBlocks: new Map(),
    pendingQueue: [],
    flushTimer: null,
    intersectionObserver: null,
    mutationObserver: null,
    mutationTimer: null,
    hoverKeyPressed: false,
    lastHoverTarget: null
  };

  let ui = null;

  function safeSendMessage(payload) {
    return new Promise((resolve) => {
      try {
        chrome.runtime.sendMessage(payload, (response) => {
          if (chrome.runtime.lastError) {
            resolve({ ok: false, error: chrome.runtime.lastError.message });
            return;
          }
          resolve(response || { ok: false, error: '无响应' });
        });
      } catch (err) {
        resolve({ ok: false, error: String(err) });
      }
    });
  }

  function syncBadgeAndBall() {
    const loading = state.activeRequests > 0 || state.pendingQueue.length > 0;
    const badgeState = !state.isTranslating
      ? 'idle'
      : loading
      ? 'loading'
      : state.errorCount > 0 && state.translatedCount === 0
      ? 'error'
      : 'active';

    safeSendMessage({ type: 'UPDATE_BADGE', state: badgeState });

    ui?.setBallState({
      active: state.isTranslating,
      loading,
      error: badgeState === 'error',
      displayMode: state.settings.displayMode,
      visible: state.settings.showFloatingBall,
      topPct: state.settings.floatingBallTop
    });
  }

  // ============================================================
  // Batch Queue & Concurrency Scheduler
  // ============================================================

  function enqueueBlock(record) {
    if (!record || record.status === 'queued' || record.status === 'loading' || record.status === 'done') {
      return;
    }
    record.status = 'queued';
    state.pendingQueue.push(record);
    scheduleQueueFlush();
  }

  function scheduleQueueFlush() {
    if (state.flushTimer) return;
    state.flushTimer = setTimeout(() => {
      state.flushTimer = null;
      drainQueue();
    }, 60);
  }

  function drainQueue() {
    const maxConcurrency = Math.max(1, Math.min(6, Number(state.settings.concurrency) || 3));

    while (state.activeRequests < maxConcurrency && state.pendingQueue.length > 0) {
      const batch = [];
      let totalChars = 0;
      const maxBatchItems = state.settings.engine === 'openai' ? 6 : 8;
      const maxBatchChars = state.settings.engine === 'openai' ? 1600 : 2200;

      while (state.pendingQueue.length > 0 && batch.length < maxBatchItems) {
        const next = state.pendingQueue[0];
        if (!next.el.isConnected) {
          state.pendingQueue.shift();
          continue;
        }
        if (batch.length > 0 && totalChars + next.text.length > maxBatchChars) {
          break;
        }
        state.pendingQueue.shift();
        next.status = 'loading';
        batch.push(next);
        totalChars += next.text.length;
      }

      if (batch.length === 0) break;
      dispatchBatch(batch);
    }

    syncBadgeAndBall();
  }

  async function dispatchBatch(batch) {
    state.activeRequests += 1;
    syncBadgeAndBall();

    const payloadItems = batch.map((rec, idx) => ({
      id: `${idx}`,
      text: rec.text,
      sourceLang: rec.sourceLang,
      targetLang: rec.targetLang
    }));

    const resp = await safeSendMessage({
      type: 'TRANSLATE_BATCH',
      items: payloadItems
    });

    state.activeRequests = Math.max(0, state.activeRequests - 1);

    if (resp && resp.ok && Array.isArray(resp.results)) {
      const resultMap = new Map(resp.results.map((r) => [String(r.id), r]));
      batch.forEach((rec, idx) => {
        if (!rec.el.isConnected || !rec.wrapper.isConnected) return;
        const item = resultMap.get(String(idx));
        if (item && item.translatedText) {
          rec.status = 'done';
          dom.renderTranslation(rec.wrapper, item.translatedText, rec.targetLang);
          dom.applyElementDisplayMode(rec.el, state.settings.displayMode);
          state.translatedCount += 1;
        } else {
          rec.status = 'error';
          state.errorCount += 1;
          dom.renderError(rec.wrapper, '译文为空');
        }
      });
    } else {
      const errText = resp?.error || '网络异常';
      batch.forEach((rec) => {
        if (!rec.el.isConnected || !rec.wrapper.isConnected) return;
        rec.status = 'error';
        state.errorCount += 1;
        dom.renderError(rec.wrapper, errText);
        // Allow click-to-retry on error wrapper
        rec.wrapper.onclick = (e) => {
          e.stopPropagation();
          rec.wrapper.onclick = null;
          rec.wrapper.classList.remove('ibt-error');
          rec.wrapper.classList.add('ibt-loading');
          const inner = rec.wrapper.querySelector('.ibt-trans-inner');
          if (inner) {
            inner.innerHTML =
              '<span class="ibt-loading-dots" aria-label="重试中"><span></span><span></span><span></span></span>';
          }
          rec.status = 'idle';
          enqueueBlock(rec);
        };
      });
    }

    if (state.pendingQueue.length > 0) {
      drainQueue();
    } else {
      syncBadgeAndBall();
    }
  }

  // ============================================================
  // Full-Page Immersive Translation Lifecycle
  // ============================================================

  function setupIntersectionObserver() {
    if (state.intersectionObserver) {
      state.intersectionObserver.disconnect();
    }
    state.intersectionObserver = new IntersectionObserver(
      (entries) => {
        if (!state.isTranslating) return;
        for (const entry of entries) {
          if (!entry.isIntersecting) continue;
          const record = state.trackedBlocks.get(entry.target);
          if (record && record.status === 'idle') {
            state.intersectionObserver.unobserve(entry.target);
            enqueueBlock(record);
          }
        }
      },
      {
        rootMargin: '400px 0px 450px 0px',
        threshold: 0.01
      }
    );
  }

  function registerCandidates(candidates) {
    for (const item of candidates) {
      if (state.trackedBlocks.has(item.el)) continue;

      const pair = langDetect.resolveTranslationPair(
        item.text,
        state.settings.direction,
        state.pagePrimaryLang
      );
      if (!pair.shouldTranslate || !pair.targetLang) continue;

      const { wrapper } = dom.createOrGetWrapper(item.el, {
        excludeNestedBlocks: item.excludeNestedBlocks
      });

      const record = {
        el: item.el,
        text: item.text,
        excludeNestedBlocks: item.excludeNestedBlocks,
        sourceLang: pair.sourceLang,
        targetLang: pair.targetLang,
        wrapper,
        status: 'idle'
      };

      state.trackedBlocks.set(item.el, record);

      if (state.intersectionObserver) {
        state.intersectionObserver.observe(item.el);
      } else {
        enqueueBlock(record);
      }
    }
  }

  function setupMutationObserver() {
    if (state.mutationObserver) {
      state.mutationObserver.disconnect();
    }
    if (!document.body) return;

    state.mutationObserver = new MutationObserver((mutations) => {
      if (!state.isTranslating) return;
      let hasNewElements = false;
      for (const m of mutations) {
        for (const node of m.addedNodes) {
          if (
            node.nodeType === 1 &&
            !node.classList?.contains('ibt-trans-wrapper') &&
            !node.classList?.contains('ibt-ui-host') &&
            !node.classList?.contains('ibt-orig-text-wrap')
          ) {
            hasNewElements = true;
            break;
          }
        }
        if (hasNewElements) break;
      }

      if (!hasNewElements) return;

      if (state.mutationTimer) clearTimeout(state.mutationTimer);
      state.mutationTimer = setTimeout(() => {
        if (!state.isTranslating) return;
        const fresh = dom.collectTranslatableBlocks(document.body, {
          scope: state.settings.scope
        });
        registerCandidates(fresh);
      }, 320);
    });

    state.mutationObserver.observe(document.body, {
      childList: true,
      subtree: true
    });
  }

  function startPageTranslation(silent = false) {
    if (!document.body) return;
    if (state.isTranslating) return;

    state.isTranslating = true;
    state.translatedCount = 0;
    state.errorCount = 0;

    dom.applyGlobalTheme(state.settings);
    setupIntersectionObserver();

    const candidates = dom.collectTranslatableBlocks(document.body, {
      scope: state.settings.scope
    });

    // Detect page primary language from first 40 candidate blocks
    state.pagePrimaryLang = langDetect.detectPagePrimaryLang(
      candidates.slice(0, 40).map((c) => c.text)
    );

    registerCandidates(candidates);
    setupMutationObserver();
    syncBadgeAndBall();

    if (!silent) {
      const targetTip =
        state.settings.direction === 'en2zh'
          ? '英 → 中'
          : state.settings.direction === 'zh2en'
          ? '中 → 英'
          : state.pagePrimaryLang === 'zh'
          ? '自动识别：中 → 英'
          : '自动识别：英 → 中';
      if (state.trackedBlocks.size === 0) {
        ui?.showToast('当前页面未发现需要翻译的段落');
      } else {
        ui?.showToast(`已开启沉浸式双语翻译（${targetTip}）`);
      }
    }
  }

  function stopPageTranslation(silent = false) {
    state.isTranslating = false;
    state.pendingQueue = [];
    if (state.flushTimer) {
      clearTimeout(state.flushTimer);
      state.flushTimer = null;
    }
    if (state.intersectionObserver) {
      state.intersectionObserver.disconnect();
      state.intersectionObserver = null;
    }
    if (state.mutationObserver) {
      state.mutationObserver.disconnect();
      state.mutationObserver = null;
    }
    state.trackedBlocks.clear();
    dom.clearAllTranslations(document);
    syncBadgeAndBall();

    if (!silent) {
      ui?.showToast('已恢复原文');
    }
  }

  function togglePageTranslation() {
    if (state.isTranslating) {
      stopPageTranslation(false);
    } else {
      startPageTranslation(false);
    }
  }

  function restartPageTranslation() {
    if (!state.isTranslating) return;
    stopPageTranslation(true);
    startPageTranslation(true);
  }

  async function toggleDisplayMode() {
    const nextMode =
      state.settings.displayMode === 'bilingual' ? 'only-translation' : 'bilingual';
    state.settings = await defaults.persistSettings({ displayMode: nextMode });
    applyDisplayModeToAll(nextMode);
    syncBadgeAndBall();
    ui?.showToast(nextMode === 'only-translation' ? '已切换：仅显示译文' : '已切换：双语对照');
  }

  function applyDisplayModeToAll(mode) {
    dom.applyGlobalTheme({ ...state.settings, displayMode: mode });
    for (const rec of state.trackedBlocks.values()) {
      if (rec.status === 'done') {
        dom.applyElementDisplayMode(rec.el, mode);
      }
    }
  }

  // ============================================================
  // Single Paragraph Translation (Alt/Ctrl/Shift + Hover)
  // ============================================================

  function matchesHoverHotkey(e) {
    const key = state.settings.hoverHotkey;
    if (!key || key === 'None') return false;
    return e.key === key;
  }

  function translateSingleParagraph(targetEl) {
    const block = dom.findClosestTranslatableBlock(targetEl);
    if (!block) return;

    // If already translated individually, toggle it off
    if (block.el.getAttribute('data-ibt-block-id')) {
      dom.removeTranslationFromElement(block.el);
      state.trackedBlocks.delete(block.el);
      return;
    }

    const pair = langDetect.resolveTranslationPair(
      block.text,
      state.settings.direction,
      state.pagePrimaryLang
    );
    if (!pair.shouldTranslate || !pair.targetLang) return;

    dom.applyGlobalTheme(state.settings);
    const { wrapper } = dom.createOrGetWrapper(block.el, {
      excludeNestedBlocks: block.excludeNestedBlocks
    });
    const record = {
      el: block.el,
      text: block.text,
      excludeNestedBlocks: block.excludeNestedBlocks,
      sourceLang: pair.sourceLang,
      targetLang: pair.targetLang,
      wrapper,
      status: 'idle'
    };
    state.trackedBlocks.set(block.el, record);
    enqueueBlock(record);
  }

  function setupHoverHotkey() {
    document.addEventListener(
      'mousemove',
      (e) => {
        state.lastHoverTarget = e.target;
      },
      { passive: true }
    );

    document.addEventListener('keydown', (e) => {
      if (e.repeat) return;
      if (!matchesHoverHotkey(e)) return;
      if (e.ctrlKey && e.altKey) return;
      state.hoverKeyPressed = true;
    });

    document.addEventListener('keyup', (e) => {
      if (!matchesHoverHotkey(e)) return;
      // Trigger single-paragraph translation on clean tap of hotkey while hovering a paragraph
      if (state.hoverKeyPressed && state.lastHoverTarget) {
        // Avoid triggering when user pressed a combo like Alt+A or Alt+Tab
        translateSingleParagraph(state.lastHoverTarget);
      }
      state.hoverKeyPressed = false;
    });

    // Cancel tap if another key is pressed while holding the hotkey (e.g., Alt+A) or window loses focus (Alt+Tab)
    document.addEventListener('keydown', (e) => {
      if (state.hoverKeyPressed && !matchesHoverHotkey(e)) {
        state.hoverKeyPressed = false;
      }
    });

    window.addEventListener('blur', () => {
      state.hoverKeyPressed = false;
    });
  }

  // ============================================================
  // Selection Translation
  // ============================================================

  async function translateSelectionAndShowCard(text, x, y) {
    const clean = (text || '').replace(/\s+/g, ' ').trim();
    if (!clean) return;

    const pair = langDetect.resolveTranslationPair(clean, state.settings.direction, state.pagePrimaryLang);
    const targetLang = pair.targetLang || (pair.detected === 'zh' ? 'en' : 'zh-CN');
    const sourceLang = pair.sourceLang || 'auto';
    const label = targetLang === 'en' ? '译境 · 中 → 英' : '译境 · 英 → 中';

    ui?.showSelectionCardLoading(clean, x, y, label);

    const resp = await safeSendMessage({
      type: 'TRANSLATE_SINGLE',
      text: clean,
      sourceLang,
      targetLang
    });

    if (resp && resp.ok) {
      ui?.updateSelectionCardResult(resp.translatedText, targetLang, null);
    } else {
      ui?.updateSelectionCardResult('', targetLang, resp?.error || '请求失败');
    }
  }

  function setupSelectionListener() {
    document.addEventListener('mouseup', (e) => {
      if (!state.settings.enableSelectionTranslate) return;
      if (ui?.isEventInsideUI(e)) return;

      setTimeout(() => {
        const sel = window.getSelection();
        const text = sel ? sel.toString().replace(/\s+/g, ' ').trim() : '';
        if (!text || text.length < 2 || text.length > 1500) {
          return;
        }
        const info = langDetect.analyzeText(text);
        if (info.lang === 'skip') return;

        let x = e.clientX;
        let y = e.clientY;
        try {
          if (sel.rangeCount > 0) {
            const rect = sel.getRangeAt(0).getBoundingClientRect();
            if (rect && (rect.width > 0 || rect.height > 0)) {
              x = rect.right;
              y = rect.bottom;
            }
          }
        } catch {
          // ignore
        }

        if (state.settings.selectionTriggerMode === 'instant') {
          translateSelectionAndShowCard(text, x, y);
        } else {
          ui?.showSelectionTrigger({ text, x, y });
        }
      }, 20);
    });

    document.addEventListener('mousedown', (e) => {
      if (ui?.isEventInsideUI(e)) return;
      ui?.hideSelectionUI();
    });

    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') {
        ui?.hideSelectionUI();
      }
    });
  }

  // ============================================================
  // Message & Storage Synchronization
  // ============================================================

  function setupMessaging() {
    chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
      if (!message || typeof message !== 'object') return false;

      switch (message.type) {
        case 'GET_PAGE_STATE': {
          sendResponse({
            ok: true,
            isTranslating: state.isTranslating,
            translatedCount: state.translatedCount,
            totalTracked: state.trackedBlocks.size,
            pagePrimaryLang: state.pagePrimaryLang,
            domain: defaults.normalizeDomain(location.hostname),
            displayMode: state.settings.displayMode
          });
          break;
        }

        case 'TOGGLE_PAGE_TRANSLATE': {
          togglePageTranslation();
          sendResponse({ ok: true, isTranslating: state.isTranslating });
          break;
        }

        case 'START_PAGE_TRANSLATE': {
          startPageTranslation(false);
          sendResponse({ ok: true, isTranslating: state.isTranslating });
          break;
        }

        case 'STOP_PAGE_TRANSLATE': {
          stopPageTranslation(false);
          sendResponse({ ok: true, isTranslating: state.isTranslating });
          break;
        }

        case 'TOGGLE_DISPLAY_MODE': {
          toggleDisplayMode().then(() => {
            sendResponse({ ok: true, displayMode: state.settings.displayMode });
          });
          return true;
        }

        case 'TRANSLATE_SELECTION_TEXT': {
          translateSelectionAndShowCard(
            message.text,
            Math.round(window.innerWidth / 2 - 170),
            Math.round(window.innerHeight * 0.25)
          );
          sendResponse({ ok: true });
          break;
        }

        case 'SETTINGS_UPDATED': {
          handleSettingsChanged(defaults.mergeSettings(message.settings));
          sendResponse({ ok: true });
          break;
        }

        default:
          sendResponse({ ok: false });
      }
      return false;
    });

    chrome.storage.onChanged.addListener((changes, areaName) => {
      if (areaName !== 'sync') return;
      if (changes[defaults.STORAGE_KEY]) {
        handleSettingsChanged(defaults.mergeSettings(changes[defaults.STORAGE_KEY].newValue));
      }
    });
  }

  function handleSettingsChanged(nextSettings) {
    const prev = state.settings;
    state.settings = nextSettings;

    dom.applyGlobalTheme(nextSettings);
    if (prev.displayMode !== nextSettings.displayMode) {
      applyDisplayModeToAll(nextSettings.displayMode);
    }

    syncBadgeAndBall();

    // If engine, direction, or scope changed while actively translating, re-translate cleanly
    const needsRetranslate =
      prev.engine !== nextSettings.engine ||
      prev.direction !== nextSettings.direction ||
      prev.scope !== nextSettings.scope;

    if (state.isTranslating && needsRetranslate) {
      restartPageTranslation();
    }
  }

  // ============================================================
  // Boot
  // ============================================================

  async function init() {
    state.settings = await defaults.loadSettings();
    dom.applyGlobalTheme(state.settings);

    ui = widgets.createWidgets({
      onTogglePage: () => togglePageTranslation(),
      onToggleMode: () => toggleDisplayMode(),
      onOpenOptions: () => safeSendMessage({ type: 'OPEN_OPTIONS' }),
      onHideBall: async () => {
        state.settings = await defaults.persistSettings({ showFloatingBall: false });
        ui.showToast('已隐藏悬浮球，可在插件弹窗重新开启');
      },
      onBallMove: async (topPct) => {
        state.settings = await defaults.persistSettings({ floatingBallTop: topPct });
      },
      onTriggerSelectionTranslate: ({ text, x, y }) => {
        translateSelectionAndShowCard(text, x, y);
      }
    });

    ui.mount();
    syncBadgeAndBall();
    setupHoverHotkey();
    setupSelectionListener();
    setupMessaging();

    // Check domain auto-translate rules
    const domain = defaults.normalizeDomain(location.hostname);
    if (
      domain &&
      state.settings.alwaysTranslateDomains.includes(domain) &&
      !state.settings.neverTranslateDomains.includes(domain)
    ) {
      setTimeout(() => {
        if (!state.isTranslating) {
          startPageTranslation(true);
        }
      }, 450);
    }
  }

  init();
})(typeof globalThis !== 'undefined' ? globalThis : window);
