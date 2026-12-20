/**
 * Shadow-DOM isolated in-page UI widgets:
 *  1. Floating Action Ball (draggable vertically, status ring, hover quick-action drawer)
 *  2. Selection Translation Popover (bubble trigger + crisp card with Copy & TTS pronunciation)
 *  3. Lightweight Toast notification
 */
(function (root) {
  const WIDGET_STYLES = `
    :host {
      all: initial;
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", "PingFang SC", "Hiragino Sans GB", "Microsoft YaHei", sans-serif;
    }
    * {
      box-sizing: border-box;
    }

    /* ===== Floating Action Ball ===== */
    .ibt-fab-wrap {
      position: fixed;
      right: 0;
      z-index: 2147483645;
      display: flex;
      align-items: center;
      flex-direction: row-reverse;
      gap: 8px;
      user-select: none;
      transition: transform 0.2s ease, opacity 0.2s ease;
    }

    .ibt-fab-wrap.ibt-hidden {
      display: none !important;
    }

    .ibt-fab-btn {
      position: relative;
      width: 44px;
      height: 44px;
      border-radius: 22px 0 0 22px;
      border: 1px solid rgba(15, 23, 42, 0.1);
      border-right: none;
      background: rgba(255, 255, 255, 0.96);
      color: #1e293b;
      box-shadow: -2px 4px 16px rgba(15, 23, 42, 0.14);
      cursor: pointer;
      display: flex;
      align-items: center;
      justify-content: center;
      padding-left: 4px;
      backdrop-filter: blur(10px);
      transition: width 0.18s ease, background 0.18s ease, color 0.18s ease, box-shadow 0.18s ease;
    }

    .ibt-fab-btn:hover {
      width: 50px;
      box-shadow: -3px 6px 20px rgba(37, 99, 235, 0.24);
    }

    .ibt-fab-btn.ibt-active {
      background: linear-gradient(135deg, #2563eb 0%, #4f46e5 100%);
      color: #ffffff;
      border-color: rgba(255, 255, 255, 0.22);
    }

    .ibt-fab-btn.ibt-error {
      background: linear-gradient(135deg, #ef4444 0%, #dc2626 100%);
      color: #ffffff;
    }

    .ibt-fab-icon {
      width: 22px;
      height: 22px;
      display: flex;
      align-items: center;
      justify-content: center;
      font-size: 15px;
      font-weight: 700;
      letter-spacing: -0.02em;
    }

    .ibt-fab-spinner {
      position: absolute;
      inset: 5px;
      border-radius: 50%;
      border: 2px solid transparent;
      border-top-color: currentColor;
      border-right-color: currentColor;
      opacity: 0;
      pointer-events: none;
    }

    .ibt-fab-btn.ibt-loading .ibt-fab-spinner {
      opacity: 0.9;
      animation: ibt-spin 0.8s linear infinite;
    }

    @keyframes ibt-spin {
      to { transform: rotate(360deg); }
    }

    /* Quick Action Drawer on Hover */
    .ibt-fab-menu {
      display: flex;
      align-items: center;
      gap: 4px;
      padding: 5px 8px;
      border-radius: 999px;
      background: rgba(15, 23, 42, 0.9);
      color: #f8fafc;
      box-shadow: 0 6px 22px rgba(15, 23, 42, 0.22);
      backdrop-filter: blur(12px);
      opacity: 0;
      transform: translateX(10px) scale(0.95);
      pointer-events: none;
      transition: opacity 0.16s ease, transform 0.16s ease;
    }

    .ibt-fab-wrap:hover .ibt-fab-menu,
    .ibt-fab-wrap.ibt-menu-open .ibt-fab-menu {
      opacity: 1;
      transform: translateX(0) scale(1);
      pointer-events: auto;
    }

    .ibt-fab-wrap.ibt-dragging .ibt-fab-menu {
      opacity: 0 !important;
      pointer-events: none !important;
    }

    .ibt-mini-btn {
      border: none;
      background: transparent;
      color: #e2e8f0;
      font-size: 12px;
      line-height: 1;
      padding: 6px 8px;
      border-radius: 999px;
      cursor: pointer;
      white-space: nowrap;
      display: inline-flex;
      align-items: center;
      gap: 4px;
      transition: background 0.15s ease, color 0.15s ease;
    }

    .ibt-mini-btn:hover {
      background: rgba(255, 255, 255, 0.15);
      color: #ffffff;
    }

    /* ===== Selection Trigger Bubble ===== */
    .ibt-sel-trigger {
      position: fixed;
      z-index: 2147483646;
      width: 30px;
      height: 30px;
      border-radius: 9px;
      border: 1px solid rgba(37, 99, 235, 0.25);
      background: linear-gradient(135deg, #2563eb 0%, #4f46e5 100%);
      color: #ffffff;
      font-size: 13px;
      font-weight: 700;
      cursor: pointer;
      display: none;
      align-items: center;
      justify-content: center;
      box-shadow: 0 4px 14px rgba(37, 99, 235, 0.35);
      transition: transform 0.12s ease, box-shadow 0.12s ease;
    }

    .ibt-sel-trigger.ibt-visible {
      display: flex;
      animation: ibt-pop 0.14s ease-out;
    }

    .ibt-sel-trigger:hover {
      transform: scale(1.08);
      box-shadow: 0 6px 18px rgba(37, 99, 235, 0.45);
    }

    @keyframes ibt-pop {
      from { opacity: 0; transform: scale(0.85) translateY(3px); }
      to { opacity: 1; transform: scale(1) translateY(0); }
    }

    /* ===== Selection Popover Card ===== */
    .ibt-sel-card {
      position: fixed;
      z-index: 2147483646;
      width: 340px;
      max-width: calc(100vw - 24px);
      background: #ffffff;
      color: #0f172a;
      border: 1px solid rgba(15, 23, 42, 0.1);
      border-radius: 12px;
      box-shadow: 0 14px 36px rgba(15, 23, 42, 0.18), 0 2px 6px rgba(15, 23, 42, 0.06);
      display: none;
      flex-direction: column;
      overflow: hidden;
      font-size: 14px;
      line-height: 1.55;
    }

    .ibt-sel-card.ibt-visible {
      display: flex;
      animation: ibt-pop 0.16s ease-out;
    }

    .ibt-sel-header {
      display: flex;
      align-items: center;
      justify-content: space-between;
      padding: 8px 12px;
      background: #f8fafc;
      border-bottom: 1px solid #e2e8f0;
      font-size: 12px;
      color: #475569;
    }

    .ibt-sel-badge {
      display: inline-flex;
      align-items: center;
      gap: 5px;
      font-weight: 600;
      color: #2563eb;
    }

    .ibt-sel-actions {
      display: flex;
      align-items: center;
      gap: 4px;
    }

    .ibt-icon-btn {
      border: none;
      background: transparent;
      color: #64748b;
      cursor: pointer;
      padding: 3px 6px;
      border-radius: 6px;
      font-size: 12px;
      display: inline-flex;
      align-items: center;
      gap: 3px;
      transition: background 0.15s ease, color 0.15s ease;
    }

    .ibt-icon-btn:hover {
      background: #e2e8f0;
      color: #0f172a;
    }

    .ibt-sel-body {
      padding: 12px 14px;
      max-height: 260px;
      overflow-y: auto;
    }

    .ibt-sel-source {
      font-size: 12px;
      color: #64748b;
      margin-bottom: 8px;
      padding-bottom: 8px;
      border-bottom: 1px dashed #e2e8f0;
      display: -webkit-box;
      -webkit-line-clamp: 3;
      -webkit-box-orient: vertical;
      overflow: hidden;
    }

    .ibt-sel-result {
      font-size: 14px;
      color: #0f172a;
      white-space: pre-wrap;
      word-break: break-word;
    }

    .ibt-sel-result.ibt-loading {
      color: #64748b;
    }

    .ibt-sel-result.ibt-error {
      color: #dc2626;
      font-size: 13px;
    }

    /* ===== Toast ===== */
    .ibt-toast {
      position: fixed;
      bottom: 24px;
      left: 50%;
      transform: translateX(-50%) translateY(16px);
      z-index: 2147483647;
      background: rgba(15, 23, 42, 0.92);
      color: #ffffff;
      padding: 9px 16px;
      border-radius: 999px;
      font-size: 13px;
      box-shadow: 0 8px 24px rgba(15, 23, 42, 0.24);
      opacity: 0;
      pointer-events: none;
      transition: opacity 0.2s ease, transform 0.2s ease;
      max-width: 80vw;
      text-align: center;
    }

    .ibt-toast.ibt-visible {
      opacity: 1;
      transform: translateX(-50%) translateY(0);
    }

    @media (prefers-color-scheme: dark) {
      .ibt-fab-btn:not(.ibt-active):not(.ibt-error) {
        background: rgba(30, 41, 59, 0.94);
        color: #f1f5f9;
        border-color: rgba(255, 255, 255, 0.12);
      }
      .ibt-sel-card {
        background: #1e293b;
        color: #f1f5f9;
        border-color: rgba(255, 255, 255, 0.12);
      }
      .ibt-sel-header {
        background: #0f172a;
        border-bottom-color: #334155;
        color: #cbd5e1;
      }
      .ibt-sel-badge {
        color: #60a5fa;
      }
      .ibt-sel-source {
        color: #94a3b8;
        border-bottom-color: #334155;
      }
      .ibt-sel-result {
        color: #f8fafc;
      }
      .ibt-icon-btn {
        color: #94a3b8;
      }
      .ibt-icon-btn:hover {
        background: #334155;
        color: #ffffff;
      }
    }
  `;

  function createWidgets(callbacks) {
    const host = document.createElement('div');
    host.className = 'ibt-ui-host';
    host.setAttribute('data-ibt-ui', '1');
    const shadow = host.attachShadow({ mode: 'open' });

    const styleEl = document.createElement('style');
    styleEl.textContent = WIDGET_STYLES;
    shadow.appendChild(styleEl);

    // 1. Floating Action Ball
    const fabWrap = document.createElement('div');
    fabWrap.className = 'ibt-fab-wrap';
    fabWrap.style.top = '55%';
    fabWrap.innerHTML = `
      <button class="ibt-fab-btn" type="button" title="译境：点击切换双语翻译 (Alt+A)，上下拖动调整位置">
        <span class="ibt-fab-spinner"></span>
        <span class="ibt-fab-icon">译</span>
      </button>
      <div class="ibt-fab-menu">
        <button class="ibt-mini-btn" data-action="toggle-mode" type="button" title="切换双语 / 仅译文 (Alt+S)">双语/译文</button>
        <button class="ibt-mini-btn" data-action="options" type="button" title="打开设置">设置</button>
        <button class="ibt-mini-btn" data-action="hide" type="button" title="隐藏悬浮球">隐藏</button>
      </div>
    `;
    shadow.appendChild(fabWrap);

    const fabBtn = fabWrap.querySelector('.ibt-fab-btn');
    const modeBtn = fabWrap.querySelector('[data-action="toggle-mode"]');
    const optionsBtn = fabWrap.querySelector('[data-action="options"]');
    const hideBtn = fabWrap.querySelector('[data-action="hide"]');

    // Vertical drag support for Floating Ball
    let dragStartY = 0;
    let startTopPx = 0;
    let moved = false;

    fabBtn.addEventListener('pointerdown', (e) => {
      if (e.button !== 0) return;
      dragStartY = e.clientY;
      startTopPx = fabWrap.getBoundingClientRect().top;
      moved = false;
      fabBtn.setPointerCapture(e.pointerId);
    });

    fabBtn.addEventListener('pointermove', (e) => {
      if (!fabBtn.hasPointerCapture(e.pointerId)) return;
      const dy = e.clientY - dragStartY;
      if (Math.abs(dy) > 5) {
        moved = true;
        fabWrap.classList.add('ibt-dragging');
      }
      if (!moved) return;
      const minY = 40;
      const maxY = window.innerHeight - 80;
      const nextY = Math.max(minY, Math.min(maxY, startTopPx + dy));
      const pct = Math.round((nextY / window.innerHeight) * 100);
      fabWrap.style.top = `${pct}%`;
    });

    fabBtn.addEventListener('pointerup', (e) => {
      if (!fabBtn.hasPointerCapture(e.pointerId)) return;
      fabBtn.releasePointerCapture(e.pointerId);
      fabWrap.classList.remove('ibt-dragging');
      if (moved) {
        const topPct = parseFloat(fabWrap.style.top) || 55;
        callbacks.onBallMove?.(topPct);
      } else {
        callbacks.onTogglePage?.();
      }
    });

    modeBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      callbacks.onToggleMode?.();
    });

    optionsBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      callbacks.onOpenOptions?.();
    });

    hideBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      fabWrap.classList.add('ibt-hidden');
      callbacks.onHideBall?.();
    });

    // 2. Selection Trigger Bubble
    const selTrigger = document.createElement('button');
    selTrigger.className = 'ibt-sel-trigger';
    selTrigger.type = 'button';
    selTrigger.textContent = '译';
    selTrigger.title = '翻译选中文本';
    shadow.appendChild(selTrigger);

    // 3. Selection Translation Popover Card
    const selCard = document.createElement('div');
    selCard.className = 'ibt-sel-card';
    selCard.innerHTML = `
      <div class="ibt-sel-header">
        <span class="ibt-sel-badge">译境 · 划词翻译</span>
        <div class="ibt-sel-actions">
          <button class="ibt-icon-btn" data-act="speak" type="button" title="朗读译文">朗读</button>
          <button class="ibt-icon-btn" data-act="copy" type="button" title="复制译文">复制</button>
          <button class="ibt-icon-btn" data-act="close" type="button" title="关闭">✕</button>
        </div>
      </div>
      <div class="ibt-sel-body">
        <div class="ibt-sel-source"></div>
        <div class="ibt-sel-result"></div>
      </div>
    `;
    shadow.appendChild(selCard);

    const selBadge = selCard.querySelector('.ibt-sel-badge');
    const selSourceEl = selCard.querySelector('.ibt-sel-source');
    const selResultEl = selCard.querySelector('.ibt-sel-result');
    const copyBtn = selCard.querySelector('[data-act="copy"]');
    const speakBtn = selCard.querySelector('[data-act="speak"]');
    const closeBtn = selCard.querySelector('[data-act="close"]');

    let currentTranslatedText = '';
    let currentTargetLang = 'zh-CN';
    let pendingSelection = null;

    selTrigger.addEventListener('mousedown', (e) => e.preventDefault());
    selTrigger.addEventListener('click', (e) => {
      e.stopPropagation();
      selTrigger.classList.remove('ibt-visible');
      if (pendingSelection) {
        callbacks.onTriggerSelectionTranslate?.(pendingSelection);
      }
    });

    copyBtn.addEventListener('click', async () => {
      if (!currentTranslatedText) return;
      try {
        await navigator.clipboard.writeText(currentTranslatedText);
        copyBtn.textContent = '已复制';
        setTimeout(() => {
          copyBtn.textContent = '复制';
        }, 1400);
      } catch {
        // ignore
      }
    });

    speakBtn.addEventListener('click', () => {
      if (!currentTranslatedText || typeof speechSynthesis === 'undefined') return;
      try {
        speechSynthesis.cancel();
        const utter = new SpeechSynthesisUtterance(currentTranslatedText);
        utter.lang = currentTargetLang === 'en' ? 'en-US' : 'zh-CN';
        speechSynthesis.speak(utter);
      } catch {
        // ignore
      }
    });

    closeBtn.addEventListener('click', () => hideSelectionUI());

    // 4. Toast
    const toastEl = document.createElement('div');
    toastEl.className = 'ibt-toast';
    shadow.appendChild(toastEl);
    let toastTimer = null;

    function showToast(msg, duration = 2200) {
      toastEl.textContent = msg;
      toastEl.classList.add('ibt-visible');
      if (toastTimer) clearTimeout(toastTimer);
      toastTimer = setTimeout(() => {
        toastEl.classList.remove('ibt-visible');
      }, duration);
    }

    function clampPosition(x, y, width, height) {
      const margin = 12;
      const left = Math.max(margin, Math.min(window.innerWidth - width - margin, x));
      let top = y + 10;
      if (top + height > window.innerHeight - margin) {
        top = Math.max(margin, y - height - 14);
      }
      return { left, top };
    }

    function showSelectionTrigger(selectionInfo) {
      pendingSelection = selectionInfo;
      const pos = clampPosition(selectionInfo.x, selectionInfo.y, 34, 34);
      selTrigger.style.left = `${pos.left}px`;
      selTrigger.style.top = `${pos.top}px`;
      selTrigger.classList.add('ibt-visible');
    }

    function showSelectionCardLoading(sourceText, x, y, directionLabel) {
      selTrigger.classList.remove('ibt-visible');
      currentTranslatedText = '';
      selBadge.textContent = directionLabel || '译境 · 划词翻译';
      selSourceEl.textContent = sourceText;
      selResultEl.className = 'ibt-sel-result ibt-loading';
      selResultEl.textContent = '正在翻译...';

      const pos = clampPosition(x, y, 340, 180);
      selCard.style.left = `${pos.left}px`;
      selCard.style.top = `${pos.top}px`;
      selCard.classList.add('ibt-visible');
    }

    function updateSelectionCardResult(translatedText, targetLang, errorMsg) {
      if (errorMsg) {
        currentTranslatedText = '';
        selResultEl.className = 'ibt-sel-result ibt-error';
        selResultEl.textContent = `翻译失败：${errorMsg}`;
        return;
      }
      currentTranslatedText = translatedText;
      currentTargetLang = targetLang || 'zh-CN';
      selResultEl.className = 'ibt-sel-result';
      selResultEl.textContent = translatedText || '（无译文）';
    }

    function hideSelectionUI() {
      selTrigger.classList.remove('ibt-visible');
      selCard.classList.remove('ibt-visible');
      pendingSelection = null;
    }

    function setBallState({ active, loading, error, displayMode, visible, topPct }) {
      if (typeof visible === 'boolean') {
        fabWrap.classList.toggle('ibt-hidden', !visible);
      }
      if (typeof topPct === 'number' && !Number.isNaN(topPct)) {
        fabWrap.style.top = `${Math.max(8, Math.min(90, topPct))}%`;
      }
      fabBtn.classList.toggle('ibt-active', Boolean(active));
      fabBtn.classList.toggle('ibt-loading', Boolean(loading));
      fabBtn.classList.toggle('ibt-error', Boolean(error));
      if (displayMode) {
        modeBtn.textContent = displayMode === 'only-translation' ? '切换双语' : '仅看译文';
      }
    }

    function isEventInsideUI(event) {
      const path = event.composedPath ? event.composedPath() : [];
      return path.includes(host);
    }

    function mount() {
      if (!host.isConnected && document.documentElement) {
        document.documentElement.appendChild(host);
      }
    }

    return {
      mount,
      setBallState,
      showToast,
      showSelectionTrigger,
      showSelectionCardLoading,
      updateSelectionCardResult,
      hideSelectionUI,
      isEventInsideUI
    };
  }

  root.__IBT__ = root.__IBT__ || {};
  root.__IBT__.widgets = { createWidgets };
})(typeof globalThis !== 'undefined' ? globalThis : window);
