/**
 * Multi-engine translation layer with batching, LRU caching, retries, and safe fallbacks.
 * Engines:
 *  - google: Google Translate free web API (zero-config, out-of-the-box)
 *  - openai: Any OpenAI-compatible Chat Completions API (DeepSeek, OpenAI, SiliconFlow, OpenRouter, Ollama, etc.)
 *  - deepl:  DeepL Free / Pro API
 */

import { PROMPT_STYLES } from '../shared/constants.js';

const MAX_CACHE_SIZE = 3000;
const translationCache = new Map();

function makeCacheKey(engine, settings, sourceLang, targetLang, text) {
  let variant = '';
  if (engine === 'openai') {
    variant = `${settings.openai?.model || ''}:${settings.openai?.promptStyle || 'natural'}:${settings.openai?.customPrompt || ''}`;
  }
  return `${engine}|${sourceLang}|${targetLang}|${variant}|${text}`;
}

export function getCachedTranslation(key) {
  if (!translationCache.has(key)) return undefined;
  const value = translationCache.get(key);
  // Refresh LRU order
  translationCache.delete(key);
  translationCache.set(key, value);
  return value;
}

export function setCachedTranslation(key, value) {
  if (translationCache.has(key)) {
    translationCache.delete(key);
  } else if (translationCache.size >= MAX_CACHE_SIZE) {
    const oldestKey = translationCache.keys().next().value;
    translationCache.delete(oldestKey);
  }
  translationCache.set(key, value);
}

export function clearTranslationCache() {
  translationCache.clear();
}

async function fetchWithRetry(url, options, retries = 2) {
  let lastError;
  for (let attempt = 0; attempt <= retries; attempt++) {
    try {
      const controller = new AbortController();
      const timeoutMs = options?.timeoutMs || 25000;
      const timer = setTimeout(() => controller.abort(), timeoutMs);
      const response = await fetch(url, { ...options, signal: controller.signal });
      clearTimeout(timer);

      if (response.ok) {
        return response;
      }

      // Retry on rate limit or server error
      if ((response.status === 429 || response.status >= 500) && attempt < retries) {
        await sleep(500 * Math.pow(2, attempt));
        continue;
      }

      const errorText = await response.text().catch(() => '');
      throw new Error(`HTTP ${response.status}${errorText ? `: ${errorText.slice(0, 180)}` : ''}`);
    } catch (err) {
      lastError = err;
      if (attempt < retries && err?.name !== 'TypeError') {
        await sleep(400 * Math.pow(2, attempt));
        continue;
      }
      if (attempt < retries) {
        await sleep(400 * Math.pow(2, attempt));
        continue;
      }
    }
  }
  throw lastError || new Error('网络请求失败');
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

// ============================================================
// Engine 1: Google Translate (Free GTX endpoint)
// ============================================================

const GOOGLE_SEP_TOKEN = '\n\n⟦94827⟧\n\n';
const GOOGLE_SEP_REGEX = /\s*⟦\s*94827\s*⟧\s*/;

async function googleTranslateRaw(text, sourceLang, targetLang) {
  const sl = sourceLang === 'zh-CN' ? 'zh-CN' : sourceLang === 'en' ? 'en' : 'auto';
  const tl = targetLang === 'en' ? 'en' : 'zh-CN';

  const params = new URLSearchParams({
    client: 'gtx',
    sl,
    tl,
    dt: 't',
    q: text
  });

  const url = 'https://translate.googleapis.com/translate_a/single';
  const resp = await fetchWithRetry(
    url,
    {
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded;charset=UTF-8'
      },
      body: params.toString(),
      timeoutMs: 15000
    },
    2
  );

  const data = await resp.json();
  if (!Array.isArray(data) || !Array.isArray(data[0])) {
    throw new Error('Google 翻译返回格式异常');
  }

  return data[0]
    .map((segment) => (Array.isArray(segment) && typeof segment[0] === 'string' ? segment[0] : ''))
    .join('')
    .trim();
}

async function translateWithGoogle(texts, sourceLang, targetLang) {
  if (texts.length === 1) {
    return [await googleTranslateRaw(texts[0], sourceLang, targetLang)];
  }

  // Try batched translation if total length fits safely
  const joined = texts.join(GOOGLE_SEP_TOKEN);
  if (joined.length <= 4200) {
    try {
      const translatedJoined = await googleTranslateRaw(joined, sourceLang, targetLang);
      const parts = translatedJoined.split(GOOGLE_SEP_REGEX).map((s) => s.trim());
      if (parts.length === texts.length && parts.every((p) => p.length > 0)) {
        return parts;
      }
    } catch {
      // Fall through to individual translation
    }
  }

  // Fallback: translate items individually to guarantee exact 1-to-1 alignment
  const results = [];
  for (const item of texts) {
    results.push(await googleTranslateRaw(item, sourceLang, targetLang));
  }
  return results;
}

// ============================================================
// Engine 2: OpenAI-Compatible LLM Translator
// ============================================================

function buildOpenAISystemPrompt(targetLang, openaiConfig, isBatch) {
  const targetName = targetLang === 'en' ? 'English' : '简体中文 (Simplified Chinese)';
  const styleDesc =
    openaiConfig.customPrompt?.trim() ||
    PROMPT_STYLES[openaiConfig.promptStyle] ||
    PROMPT_STYLES.natural;

  if (isBatch) {
    return [
      `你是一位专业的中英双语翻译专家。请将用户提供的文本数组逐条精准翻译为 ${targetName}。`,
      `翻译风格要求：${styleDesc}`,
      '严格规则：',
      '1. 只输出合法 JSON 对象，格式为 {"translations": ["译文1", "译文2", ...]}，数组长度与输入完全一致。',
      '2. 不要添加任何解释、注释、Markdown 代码块标记或额外字段。',
      '3. 保留原文中的专有名词、产品名、代码标识符、数字与格式。'
    ].join('\n');
  }

  return [
    `你是一位专业的中英双语翻译专家。请将用户提供的文本精准翻译为 ${targetName}。`,
    `翻译风格要求：${styleDesc}`,
    '只输出最终译文，不要包含任何前缀、解释或引号。'
  ].join('\n');
}

function parseOpenAIBatchJson(rawContent, expectedLength) {
  if (!rawContent || typeof rawContent !== 'string') return null;
  let cleaned = rawContent.trim();
  // Strip optional markdown code fences
  cleaned = cleaned.replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/i, '').trim();

  try {
    const parsed = JSON.parse(cleaned);
    if (Array.isArray(parsed) && parsed.length === expectedLength) {
      return parsed.map((item) => String(item ?? '').trim());
    }
    if (parsed && Array.isArray(parsed.translations) && parsed.translations.length === expectedLength) {
      return parsed.translations.map((item) => String(item ?? '').trim());
    }
  } catch {
    // Try extracting embedded JSON object/array
    const objMatch = cleaned.match(/\{[\s\S]*\}/);
    if (objMatch) {
      try {
        const parsed = JSON.parse(objMatch[0]);
        if (parsed && Array.isArray(parsed.translations) && parsed.translations.length === expectedLength) {
          return parsed.translations.map((item) => String(item ?? '').trim());
        }
      } catch {
        // ignore
      }
    }
  }
  return null;
}

async function callOpenAI(messages, openaiConfig, expectJson = false) {
  const baseUrl = (openaiConfig.baseUrl || '').trim();
  if (!baseUrl) {
    throw new Error('请先在设置页填写 AI 大模型接口地址 (Base URL)');
  }

  const isLocal = /^https?:\/\/(localhost|127\.0\.0\.1|\[::1\])(?::\d+)?/i.test(baseUrl);
  const apiKey = (openaiConfig.apiKey || '').trim();
  if (!apiKey && !isLocal) {
    throw new Error('请先在设置页配置 AI 大模型 API Key');
  }

  const headers = {
    'Content-Type': 'application/json'
  };
  if (apiKey) {
    headers.Authorization = `Bearer ${apiKey}`;
  }

  const payload = {
    model: (openaiConfig.model || 'gpt-4o-mini').trim(),
    messages,
    temperature: 0.2
  };
  if (expectJson) {
    payload.response_format = { type: 'json_object' };
  }

  let resp;
  try {
    resp = await fetchWithRetry(
      baseUrl,
      {
        method: 'POST',
        headers,
        body: JSON.stringify(payload),
        timeoutMs: 35000
      },
      1
    );
  } catch (err) {
    // Some OpenAI-compatible endpoints reject response_format; retry once without it
    if (expectJson && /400|response_format/i.test(String(err.message))) {
      delete payload.response_format;
      resp = await fetchWithRetry(
        baseUrl,
        {
          method: 'POST',
          headers,
          body: JSON.stringify(payload),
          timeoutMs: 35000
        },
        1
      );
    } else {
      throw err;
    }
  }

  const data = await resp.json();
  const content = data?.choices?.[0]?.message?.content;
  if (typeof content !== 'string') {
    throw new Error('AI 接口未返回有效译文内容');
  }
  return content.trim();
}

async function translateWithOpenAI(texts, targetLang, openaiConfig) {
  if (texts.length === 1) {
    const content = await callOpenAI(
      [
        { role: 'system', content: buildOpenAISystemPrompt(targetLang, openaiConfig, false) },
        { role: 'user', content: texts[0] }
      ],
      openaiConfig,
      false
    );
    return [content];
  }

  const content = await callOpenAI(
    [
      { role: 'system', content: buildOpenAISystemPrompt(targetLang, openaiConfig, true) },
      { role: 'user', content: JSON.stringify({ texts }) }
    ],
    openaiConfig,
    true
  );

  const parsed = parseOpenAIBatchJson(content, texts.length);
  if (parsed && parsed.every((s) => s.length > 0)) {
    return parsed;
  }

  // Fallback to individual translation if model didn't honor JSON structure
  const results = [];
  for (const item of texts) {
    const single = await callOpenAI(
      [
        { role: 'system', content: buildOpenAISystemPrompt(targetLang, openaiConfig, false) },
        { role: 'user', content: item }
      ],
      openaiConfig,
      false
    );
    results.push(single);
  }
  return results;
}

// ============================================================
// Engine 3: DeepL API
// ============================================================

async function translateWithDeepL(texts, sourceLang, targetLang, deeplConfig) {
  const apiKey = (deeplConfig?.apiKey || '').trim();
  if (!apiKey) {
    throw new Error('请先在设置页配置 DeepL API Key');
  }

  const endpoint = apiKey.endsWith(':fx')
    ? 'https://api-free.deepl.com/v2/translate'
    : 'https://api.deepl.com/v2/translate';

  const body = {
    text: texts,
    target_lang: targetLang === 'en' ? 'EN-US' : 'ZH'
  };
  if (sourceLang === 'en') body.source_lang = 'EN';
  if (sourceLang === 'zh-CN' || sourceLang === 'zh') body.source_lang = 'ZH';

  const resp = await fetchWithRetry(
    endpoint,
    {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `DeepL-Auth-Key ${apiKey}`
      },
      body: JSON.stringify(body),
      timeoutMs: 20000
    },
    1
  );

  const data = await resp.json();
  if (!Array.isArray(data?.translations) || data.translations.length !== texts.length) {
    throw new Error('DeepL 返回结果数量不匹配');
  }

  return data.translations.map((t) => (t.text || '').trim());
}

// ============================================================
// Unified Translation Dispatcher (with Cache + Grouping)
// ============================================================

/**
 * Translate a batch of items: [{ id, text, sourceLang, targetLang }]
 * Returns: [{ id, translatedText, cached }]
 */
export async function translateItems(items, settings) {
  if (!Array.isArray(items) || items.length === 0) return [];

  const engine = settings?.engine || 'google';
  const results = new Array(items.length);
  // Group uncached items by `${sourceLang}->${targetLang}`
  const groups = new Map();

  for (let i = 0; i < items.length; i++) {
    const item = items[i];
    const cleanText = String(item.text || '').trim();
    if (!cleanText) {
      results[i] = { id: item.id, translatedText: '', cached: true };
      continue;
    }

    const cacheKey = makeCacheKey(engine, settings, item.sourceLang || 'auto', item.targetLang, cleanText);
    const cached = getCachedTranslation(cacheKey);
    if (cached !== undefined) {
      results[i] = { id: item.id, translatedText: cached, cached: true };
      continue;
    }

    const groupKey = `${item.sourceLang || 'auto'}->${item.targetLang}`;
    if (!groups.has(groupKey)) {
      groups.set(groupKey, {
        sourceLang: item.sourceLang || 'auto',
        targetLang: item.targetLang,
        entries: []
      });
    }
    groups.get(groupKey).entries.push({ index: i, id: item.id, text: cleanText, cacheKey });
  }

  for (const group of groups.values()) {
    const texts = group.entries.map((e) => e.text);
    let translatedList;

    if (engine === 'openai') {
      translatedList = await translateWithOpenAI(texts, group.targetLang, settings.openai || {});
    } else if (engine === 'deepl') {
      translatedList = await translateWithDeepL(texts, group.sourceLang, group.targetLang, settings.deepl || {});
    } else {
      translatedList = await translateWithGoogle(texts, group.sourceLang, group.targetLang);
    }

    for (let j = 0; j < group.entries.length; j++) {
      const entry = group.entries[j];
      const translatedText = translatedList[j] || '';
      if (translatedText) {
        setCachedTranslation(entry.cacheKey, translatedText);
      }
      results[entry.index] = {
        id: entry.id,
        translatedText,
        cached: false
      };
    }
  }

  return results;
}

export const _internal = {
  parseOpenAIBatchJson,
  buildOpenAISystemPrompt,
  GOOGLE_SEP_TOKEN,
  GOOGLE_SEP_REGEX
};
