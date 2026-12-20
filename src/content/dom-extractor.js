/**
 * Immersive DOM Extractor & Bilingual Renderer
 * Identifies readable text blocks without breaking page structure,
 * injects styled bilingual translations, supports translation-only mode,
 * and restores the original DOM cleanly.
 */
(function (root) {
  const SKIP_TAGS = new Set([
    'SCRIPT', 'STYLE', 'NOSCRIPT', 'TEMPLATE', 'IFRAME', 'SVG', 'CANVAS', 'MATH',
    'PRE', 'CODE', 'KBD', 'SAMP', 'VAR', 'TEXTAREA', 'INPUT', 'SELECT', 'OPTION',
    'AUDIO', 'VIDEO', 'OBJECT', 'EMBED', 'MAP', 'IMG', 'PICTURE', 'SOURCE',
    'BR', 'HR', 'HEAD', 'META', 'LINK', 'TITLE', 'BASE', 'DATALIST', 'PROGRESS'
  ]);

  const BLOCK_TAGS = new Set([
    'P', 'H1', 'H2', 'H3', 'H4', 'H5', 'H6', 'LI', 'BLOCKQUOTE', 'DT', 'DD',
    'FIGCAPTION', 'SUMMARY', 'CAPTION', 'TD', 'TH', 'DIV', 'SECTION', 'ARTICLE',
    'MAIN', 'ASIDE', 'HEADER', 'FOOTER', 'NAV', 'UL', 'OL', 'DL', 'TABLE',
    'TBODY', 'THEAD', 'TFOOT', 'TR', 'FORM', 'FIGURE', 'DETAILS', 'DIALOG', 'ADDRESS'
  ]);

  const ATOMIC_CONTENT_TAGS = new Set([
    'P', 'H1', 'H2', 'H3', 'H4', 'H5', 'H6', 'BLOCKQUOTE', 'LI', 'DT', 'DD',
    'FIGCAPTION', 'SUMMARY', 'CAPTION', 'TD', 'TH'
  ]);

  const CHROME_CONTAINER_TAGS = new Set(['NAV', 'HEADER', 'FOOTER']);

  let blockSeq = 0;

  function isSkippedElement(el) {
    if (!el || el.nodeType !== 1) return true;
    if (SKIP_TAGS.has(el.tagName)) return true;
    if (el.isContentEditable) return true;
    if (el.getAttribute('contenteditable') === 'true') return true;
    if (el.getAttribute('translate') === 'no') return true;
    if (el.getAttribute('aria-hidden') === 'true') return true;
    if (
      el.classList &&
      (el.classList.contains('notranslate') ||
        el.classList.contains('ibt-ignore') ||
        el.classList.contains('ibt-trans-wrapper') ||
        el.classList.contains('ibt-ui-host'))
    ) {
      return true;
    }
    return false;
  }

  function isElementVisible(el) {
    if (!el || typeof window === 'undefined' || !window.getComputedStyle) return true;
    try {
      const style = window.getComputedStyle(el);
      if (style.display === 'none' || style.visibility === 'hidden' || style.opacity === '0') {
        return false;
      }
    } catch {
      // ignore
    }
    return true;
  }

  function hasBlockChildren(el) {
    for (const child of el.children) {
      if (isSkippedElement(child)) continue;
      if (BLOCK_TAGS.has(child.tagName)) {
        return true;
      }
    }
    return false;
  }

  function isInsideChromeContainer(el) {
    let cur = el.parentElement;
    while (cur && cur !== document.body) {
      if (CHROME_CONTAINER_TAGS.has(cur.tagName)) {
        return true;
      }
      const role = cur.getAttribute && cur.getAttribute('role');
      if (role === 'navigation' || role === 'banner' || role === 'contentinfo') {
        return true;
      }
      cur = cur.parentElement;
    }
    return false;
  }

  /**
   * Extract clean readable text directly owned by `el`,
   * excluding injected translation nodes, skipped elements, and nested block children (for <li> etc.).
   */
  function extractOwnText(el, excludeNestedBlocks) {
    const parts = [];

    function walk(node) {
      if (node.nodeType === 3) {
        const val = node.nodeValue;
        if (val) parts.push(val);
        return;
      }
      if (node.nodeType !== 1) return;
      if (node.classList?.contains('ibt-trans-wrapper')) return;
      if (SKIP_TAGS.has(node.tagName)) {
        // Keep inline <code> text inside paragraphs so sentences remain grammatically intact
        if (node.tagName === 'CODE' && node.parentElement && node.parentElement.tagName !== 'PRE') {
          const codeText = (node.textContent || '').trim();
          if (codeText && codeText.length <= 60) {
            parts.push(' ' + codeText + ' ');
          }
        }
        return;
      }
      if (excludeNestedBlocks && node !== el && BLOCK_TAGS.has(node.tagName)) {
        return;
      }
      if (node.tagName === 'BR') {
        parts.push(' ');
        return;
      }
      for (const child of node.childNodes) {
        walk(child);
      }
    }

    for (const child of el.childNodes) {
      walk(child);
    }

    return parts.join('').replace(/\s+/g, ' ').trim();
  }

  /**
   * Collect candidate translatable elements under `rootNode`.
   * Returns array of { el, text, excludeNestedBlocks }
   */
  function collectTranslatableBlocks(rootNode, options = {}) {
    const scope = options.scope || 'smart';
    const langDetect = root.__IBT__?.langDetect;
    const candidates = [];
    const seen = new Set();

    function shouldAccept(el, text) {
      if (!text || text.length < 2) return false;
      if (text.length > 4500) return false; // Avoid giant malformed wrappers

      if (langDetect) {
        const info = langDetect.analyzeText(text);
        if (info.lang === 'skip') return false;

        // In smart mode, skip tiny chrome/nav labels while keeping headings & real content
        if (scope === 'smart' && isInsideChromeContainer(el)) {
          const isHeading = /^H[1-3]$/.test(el.tagName);
          if (!isHeading) {
            if (info.lang === 'en' && text.length < 28) return false;
            if (info.lang === 'zh' && info.cjkCount < 10) return false;
          }
        }
      }

      // Skip tiny standalone buttons/links outside prose unless full scope
      if (scope === 'smart' && (el.tagName === 'BUTTON' || el.tagName === 'A')) {
        if (text.length < 24) return false;
      }

      return true;
    }

    function walk(node) {
      if (!node || node.nodeType !== 1) return;
      if (isSkippedElement(node)) return;
      if (!isElementVisible(node)) return;

      const tag = node.tagName;
      const alreadyTracked = node.getAttribute('data-ibt-block-id');

      // Special handling for <li>: may have direct text AND nested <ul>/<ol>
      if (tag === 'LI') {
        const hasBlocks = hasBlockChildren(node);
        if (!alreadyTracked) {
          const ownText = extractOwnText(node, true);
          if (shouldAccept(node, ownText)) {
            if (!seen.has(node)) {
              seen.add(node);
              candidates.push({ el: node, text: ownText, excludeNestedBlocks: true });
            }
          }
        }
        if (hasBlocks) {
          for (const child of node.children) {
            if (BLOCK_TAGS.has(child.tagName)) {
              walk(child);
            }
          }
        }
        return;
      }

      // Atomic readable tags (P, H1-H6, BLOCKQUOTE, TD, TH, DD, DT, FIGCAPTION, SUMMARY, CAPTION)
      if (ATOMIC_CONTENT_TAGS.has(tag)) {
        if (hasBlockChildren(node)) {
          // Container like <blockquote><p>...</p></blockquote> -> descend into children
          for (const child of node.children) {
            walk(child);
          }
          return;
        }
        if (!alreadyTracked) {
          const text = extractOwnText(node, false);
          if (shouldAccept(node, text)) {
            if (!seen.has(node)) {
              seen.add(node);
              candidates.push({ el: node, text, excludeNestedBlocks: false });
            }
          }
        }
        return;
      }

      // Generic block containers (DIV, SECTION, ARTICLE, etc.)
      if (BLOCK_TAGS.has(tag)) {
        if (!hasBlockChildren(node)) {
          if (!alreadyTracked) {
            const text = extractOwnText(node, false);
            if (shouldAccept(node, text)) {
              if (!seen.has(node)) {
                seen.add(node);
                candidates.push({ el: node, text, excludeNestedBlocks: false });
              }
            }
          }
          return;
        }
        // Has child blocks -> descend into children
        for (const child of node.children) {
          walk(child);
        }
        return;
      }

      // Full-page mode also checks standalone inline elements with substantial text
      if (scope === 'full' && (tag === 'A' || tag === 'SPAN' || tag === 'LABEL')) {
        if (!alreadyTracked && !node.closest('[data-ibt-block-id]')) {
          const text = extractOwnText(node, false);
          if (shouldAccept(node, text)) {
            if (!seen.has(node)) {
              seen.add(node);
              candidates.push({ el: node, text, excludeNestedBlocks: false });
            }
          }
        }
        return;
      }

      for (const child of node.children) {
        walk(child);
      }
    }

    walk(rootNode);
    return candidates;
  }

  /**
   * Find the nearest translatable block element from a hovered target element (for Alt+Hover).
   */
  function findClosestTranslatableBlock(targetEl) {
    if (!targetEl || targetEl.nodeType !== 1) return null;
    if (targetEl.closest('.ibt-ui-host') || targetEl.closest('.ibt-trans-wrapper')) return null;

    let cur = targetEl;
    let depth = 0;
    while (cur && cur !== document.body && depth < 8) {
      if (isSkippedElement(cur)) return null;
      if (ATOMIC_CONTENT_TAGS.has(cur.tagName)) {
        const excludeNested = cur.tagName === 'LI';
        if (!excludeNested && hasBlockChildren(cur)) {
          return null;
        }
        const text = extractOwnText(cur, excludeNested);
        if (text.length >= 2) {
          return { el: cur, text, excludeNestedBlocks: excludeNested };
        }
      }
      if (cur.tagName === 'DIV' && !hasBlockChildren(cur)) {
        const text = extractOwnText(cur, false);
        if (text.length >= 4) {
          return { el: cur, text, excludeNestedBlocks: false };
        }
      }
      cur = cur.parentElement;
      depth++;
    }
    return null;
  }

  /**
   * Decide whether a wrapper should render as block or inline based on element layout.
   */
  function shouldRenderInline(el) {
    if (!el) return false;
    if (el.tagName === 'A' || el.tagName === 'SPAN' || el.tagName === 'LABEL' || el.tagName === 'BUTTON') {
      return true;
    }
    try {
      const style = window.getComputedStyle(el);
      if (style.display === 'inline') return true;
      if (style.display === 'flex' || style.display === 'inline-flex') {
        if (style.flexDirection === 'row' || style.flexDirection === 'row-reverse') {
          return true;
        }
      }
    } catch {
      // ignore
    }
    return false;
  }

  /**
   * Insert or retrieve the `.ibt-trans-wrapper` placeholder inside `el`.
   */
  function createOrGetWrapper(el, options = {}) {
    let blockId = el.getAttribute('data-ibt-block-id');
    if (blockId) {
      const existing = el.querySelector(`:scope > .ibt-trans-wrapper[data-ibt-for="${blockId}"]`);
      if (existing) return { blockId, wrapper: existing };
    } else {
      blockSeq += 1;
      blockId = `b${blockSeq}`;
      el.setAttribute('data-ibt-block-id', blockId);
    }

    const wrapper = document.createElement('font');
    wrapper.className = 'ibt-trans-wrapper ibt-loading';
    wrapper.setAttribute('data-ibt-for', blockId);
    wrapper.setAttribute('translate', 'no');

    if (shouldRenderInline(el)) {
      wrapper.classList.add('ibt-inline');
    } else {
      wrapper.classList.add('ibt-block');
    }

    const inner = document.createElement('font');
    inner.className = 'ibt-trans-inner';
    inner.innerHTML =
      '<span class="ibt-loading-dots" aria-label="翻译中"><span></span><span></span><span></span></span>';
    wrapper.appendChild(inner);

    // For <li> with nested <ul>/<ol>, insert right before the first nested block child
    if (options.excludeNestedBlocks) {
      let firstBlockChild = null;
      for (const child of el.children) {
        if (BLOCK_TAGS.has(child.tagName)) {
          firstBlockChild = child;
          break;
        }
      }
      if (firstBlockChild) {
        el.insertBefore(wrapper, firstBlockChild);
        return { blockId, wrapper };
      }
    }

    el.appendChild(wrapper);
    return { blockId, wrapper };
  }

  function renderTranslation(wrapper, translatedText, targetLang) {
    if (!wrapper) return;
    wrapper.classList.remove('ibt-loading', 'ibt-error');
    wrapper.classList.add('ibt-done');
    if (targetLang) {
      wrapper.setAttribute('lang', targetLang);
    }
    const inner = wrapper.querySelector('.ibt-trans-inner');
    if (inner) {
      inner.textContent = translatedText;
    } else {
      wrapper.textContent = translatedText;
    }
  }

  function renderError(wrapper, errorMsg) {
    if (!wrapper) return;
    wrapper.classList.remove('ibt-loading', 'ibt-done');
    wrapper.classList.add('ibt-error');
    const inner = wrapper.querySelector('.ibt-trans-inner');
    const msg = errorMsg ? `翻译失败：${errorMsg}` : '翻译失败，点击重试';
    if (inner) {
      inner.textContent = msg;
    } else {
      wrapper.textContent = msg;
    }
  }

  /**
   * Toggle hiding/showing original text for 'only-translation' vs 'bilingual' mode
   * without reparenting element nodes (preserving event listeners & React/Vue bindings).
   */
  function applyElementDisplayMode(el, mode) {
    if (!el || !el.isConnected) return;
    const isOnly = mode === 'only-translation';
    const isLi = el.tagName === 'LI';

    if (isOnly) {
      if (el.getAttribute('data-ibt-orig-hidden') === '1') return;
      const children = Array.from(el.childNodes);
      for (const child of children) {
        if (child.nodeType === 1) {
          if (child.classList.contains('ibt-trans-wrapper')) continue;
          if (isLi && BLOCK_TAGS.has(child.tagName)) continue;
          child.classList.add('ibt-orig-hidden');
        } else if (child.nodeType === 3 && child.nodeValue && child.nodeValue.trim().length > 0) {
          const holder = document.createElement('font');
          holder.className = 'ibt-orig-text-wrap ibt-orig-hidden';
          child.parentNode.insertBefore(holder, child);
          holder.appendChild(child);
        }
      }
      el.setAttribute('data-ibt-orig-hidden', '1');
    } else {
      if (el.getAttribute('data-ibt-orig-hidden') !== '1') return;
      restoreElementOriginalNodes(el);
    }
  }

  function restoreElementOriginalNodes(el) {
    if (!el) return;
    const wrappedTexts = el.querySelectorAll(':scope > font.ibt-orig-text-wrap');
    for (const holder of wrappedTexts) {
      while (holder.firstChild) {
        holder.parentNode.insertBefore(holder.firstChild, holder);
      }
      holder.remove();
    }
    const hiddenEls = el.querySelectorAll(':scope > .ibt-orig-hidden');
    for (const child of hiddenEls) {
      child.classList.remove('ibt-orig-hidden');
    }
    el.removeAttribute('data-ibt-orig-hidden');
  }

  function removeTranslationFromElement(el) {
    if (!el) return;
    restoreElementOriginalNodes(el);
    const blockId = el.getAttribute('data-ibt-block-id');
    if (blockId) {
      const wrapper = el.querySelector(`:scope > .ibt-trans-wrapper[data-ibt-for="${blockId}"]`);
      if (wrapper) wrapper.remove();
      el.removeAttribute('data-ibt-block-id');
    }
  }

  function clearAllTranslations(rootNode = document) {
    const blocks = rootNode.querySelectorAll('[data-ibt-block-id]');
    for (const el of blocks) {
      removeTranslationFromElement(el);
    }
    // Clean any stray wrappers
    const stray = rootNode.querySelectorAll('.ibt-trans-wrapper');
    for (const w of stray) w.remove();
  }

  function applyGlobalTheme(settings) {
    const html = document.documentElement;
    if (!html) return;
    html.setAttribute('data-ibt-style', settings.translationStyle || 'border-left');
    html.setAttribute('data-ibt-mode', settings.displayMode || 'bilingual');
    if (settings.accentColor) {
      html.style.setProperty('--ibt-accent', settings.accentColor);
    }
  }

  const api = {
    extractOwnText,
    collectTranslatableBlocks,
    findClosestTranslatableBlock,
    createOrGetWrapper,
    renderTranslation,
    renderError,
    applyElementDisplayMode,
    restoreElementOriginalNodes,
    removeTranslationFromElement,
    clearAllTranslations,
    applyGlobalTheme
  };

  root.__IBT__ = root.__IBT__ || {};
  root.__IBT__.dom = api;

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;
  }
})(typeof globalThis !== 'undefined' ? globalThis : window);
