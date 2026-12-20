/**
 * Fast & accurate Chinese / English language detection and skip heuristics.
 * Dual-mode: attaches to globalThis.__IBT__.langDetect (for MV3 content scripts)
 * and exports via module.exports (for Node unit tests).
 */
(function (root) {
  const CJK_REGEX = /[\u4e00-\u9fff\u3400-\u4dbf]/g;
  const LATIN_REGEX = /[A-Za-z]/g;
  const URL_OR_EMAIL_REGEX = /^(https?:\/\/\S+|www\.\S+|\S+@\S+\.\S+)$/i;
  const PURE_NON_LINGUISTIC_REGEX = /^[\d\s.,:;!?@#$%^&*()_+=\-[\]{}|\\/<>~`'"—–•·…€£¥₹%°±×÷]+$/;
  const HANDLE_OR_TAG_REGEX = /^[@#][A-Za-z0-9_.-]+$/;
  const CODE_LIKE_REGEX = /^(\s*(const|let|var|function|class|import|export|return|if|for|while|def|async|await|public|private|SELECT|INSERT|UPDATE)\b|\{[\s\S]*:[\s\S]*\}|\S+\(\s*.*\s*\);?)/;

  /**
   * Analyze a text string and classify its primary language.
   * Returns: { lang: 'zh' | 'en' | 'other' | 'skip', cjkCount, latinCount, charCount }
   */
  function analyzeText(rawText) {
    const text = (rawText || '').replace(/\s+/g, ' ').trim();
    if (!text) {
      return { lang: 'skip', cjkCount: 0, latinCount: 0, charCount: 0 };
    }

    if (
      URL_OR_EMAIL_REGEX.test(text) ||
      PURE_NON_LINGUISTIC_REGEX.test(text) ||
      HANDLE_OR_TAG_REGEX.test(text)
    ) {
      return { lang: 'skip', cjkCount: 0, latinCount: 0, charCount: text.length };
    }

    const cjkMatches = text.match(CJK_REGEX);
    const latinMatches = text.match(LATIN_REGEX);
    const cjkCount = cjkMatches ? cjkMatches.length : 0;
    const latinCount = latinMatches ? latinMatches.length : 0;
    const totalLangChars = cjkCount + latinCount;

    if (totalLangChars === 0) {
      return { lang: 'skip', cjkCount: 0, latinCount: 0, charCount: text.length };
    }

    // Skip single stray ASCII letter like "X", "A", "v2"
    if (cjkCount === 0 && latinCount < 2 && text.length <= 3) {
      return { lang: 'skip', cjkCount, latinCount, charCount: text.length };
    }

    // Heuristic: skip obvious code snippets when there's no Chinese
    if (cjkCount === 0 && CODE_LIKE_REGEX.test(text) && /[;{}()=<>]/.test(text)) {
      return { lang: 'skip', cjkCount, latinCount, charCount: text.length };
    }

    // Chinese characters carry ~2.5-3x semantic density compared to individual Latin letters.
    // Weight CJK by 2.5 when deciding primary language of a mixed sentence (e.g., "使用 React 构建 App").
    const weightedCjk = cjkCount * 2.5;

    if (cjkCount >= 2 && weightedCjk >= latinCount) {
      return { lang: 'zh', cjkCount, latinCount, charCount: text.length };
    }

    if (cjkCount === 1 && latinCount === 0) {
      return { lang: 'zh', cjkCount, latinCount, charCount: text.length };
    }

    if (latinCount >= 2 && latinCount > weightedCjk) {
      return { lang: 'en', cjkCount, latinCount, charCount: text.length };
    }

    if (cjkCount > 0) {
      return { lang: 'zh', cjkCount, latinCount, charCount: text.length };
    }

    return { lang: 'other', cjkCount, latinCount, charCount: text.length };
  }

  /**
   * Decide the source and target language for a block given user's direction setting
   * and optional page-level primary language.
   *
   * direction: 'auto' | 'en2zh' | 'zh2en'
   * Returns: { shouldTranslate: boolean, sourceLang: 'en' | 'zh' | 'auto', targetLang: 'zh-CN' | 'en' | null }
   */
  function resolveTranslationPair(text, direction, pagePrimaryLang) {
    const info = analyzeText(text);
    if (info.lang === 'skip') {
      return { shouldTranslate: false, sourceLang: 'auto', targetLang: null, detected: info.lang };
    }

    if (direction === 'en2zh') {
      // Translate English (or other non-Chinese text) to Chinese; skip blocks already predominantly Chinese
      if (info.lang === 'zh') {
        return { shouldTranslate: false, sourceLang: 'zh', targetLang: null, detected: 'zh' };
      }
      return { shouldTranslate: true, sourceLang: info.lang === 'en' ? 'en' : 'auto', targetLang: 'zh-CN', detected: info.lang };
    }

    if (direction === 'zh2en') {
      // Translate Chinese to English; skip blocks already predominantly English
      if (info.lang === 'en') {
        return { shouldTranslate: false, sourceLang: 'en', targetLang: null, detected: 'en' };
      }
      if (info.lang === 'zh') {
        return { shouldTranslate: true, sourceLang: 'zh-CN', targetLang: 'en', detected: 'zh' };
      }
      return { shouldTranslate: false, sourceLang: 'auto', targetLang: null, detected: info.lang };
    }

    // direction === 'auto': Smart bidirectional EN <-> ZH
    if (info.lang === 'en') {
      return { shouldTranslate: true, sourceLang: 'en', targetLang: 'zh-CN', detected: 'en' };
    }
    if (info.lang === 'zh') {
      return { shouldTranslate: true, sourceLang: 'zh-CN', targetLang: 'en', detected: 'zh' };
    }

    // Fallback for 'other' using page language hint
    if (pagePrimaryLang === 'zh') {
      return { shouldTranslate: false, sourceLang: 'auto', targetLang: null, detected: info.lang };
    }
    return { shouldTranslate: true, sourceLang: 'auto', targetLang: 'zh-CN', detected: info.lang };
  }

  /**
   * Detect the overall primary language of an array of sample texts from a webpage.
   */
  function detectPagePrimaryLang(sampleTexts) {
    let totalCjk = 0;
    let totalLatin = 0;
    for (const sample of sampleTexts || []) {
      const info = analyzeText(sample);
      totalCjk += info.cjkCount;
      totalLatin += info.latinCount;
    }
    if (totalCjk === 0 && totalLatin === 0) return 'en';
    return totalCjk * 2.5 >= totalLatin ? 'zh' : 'en';
  }

  const api = {
    analyzeText,
    resolveTranslationPair,
    detectPagePrimaryLang
  };

  root.__IBT__ = root.__IBT__ || {};
  root.__IBT__.langDetect = api;

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;
  }
})(typeof globalThis !== 'undefined' ? globalThis : window);
