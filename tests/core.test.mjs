import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');
const require = createRequire(import.meta.url);

import { DEFAULT_SETTINGS, mergeSettings } from '../src/shared/constants.js';
import { translateItems, clearTranslationCache, _internal } from '../src/background/translators.js';
const contentDefaults = require('../src/content/defaults.js');
const langDetect = require('../src/shared/lang-detect.js');

// ------------------------------------------------------------
// 1. Manifest & File Integrity Checks
// ------------------------------------------------------------
test('manifest.json is valid MV3 and all referenced files exist', () => {
  const manifestPath = path.join(rootDir, 'manifest.json');
  const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));

  assert.equal(manifest.manifest_version, 3);
  assert.ok(manifest.name);
  assert.ok(manifest.background?.service_worker);
  assert.equal(manifest.background.type, 'module');

  const filesToCheck = [
    manifest.background.service_worker,
    manifest.action.default_popup,
    manifest.options_page,
    ...Object.values(manifest.icons),
    ...Object.values(manifest.action.default_icon),
    ...manifest.content_scripts.flatMap((cs) => [...(cs.js || []), ...(cs.css || [])])
  ];

  for (const rel of filesToCheck) {
    const abs = path.join(rootDir, rel);
    assert.ok(fs.existsSync(abs), `Referenced file missing: ${rel}`);
  }
});

test('content defaults match shared ESM DEFAULT_SETTINGS exactly', () => {
  assert.deepEqual(contentDefaults.DEFAULT_SETTINGS, DEFAULT_SETTINGS);
  assert.equal(contentDefaults.STORAGE_KEY, 'ibt_settings_v1');
});

// ------------------------------------------------------------
// 2. Language Detection & Direction Resolution Tests
// ------------------------------------------------------------
test('langDetect classifies Chinese, English, mixed tech sentences, and skip patterns accurately', () => {
  assert.equal(langDetect.analyzeText('Hello world, this is a test paragraph.').lang, 'en');
  assert.equal(langDetect.analyzeText('这是一段用于测试的中文正文内容。').lang, 'zh');
  // Mixed Chinese + English tech terms -> predominantly Chinese
  assert.equal(langDetect.analyzeText('使用 React 和 TypeScript 开发高性能网页应用').lang, 'zh');
  // Mixed English + tiny Chinese quote -> predominantly English
  assert.equal(
    langDetect.analyzeText('The term 沉浸式翻译 means immersive bilingual translation in web browsers.').lang,
    'en'
  );

  // Skip non-translatable strings
  assert.equal(langDetect.analyzeText('https://github.com/example/repo').lang, 'skip');
  assert.equal(langDetect.analyzeText('user@example.com').lang, 'skip');
  assert.equal(langDetect.analyzeText('2026-12-20 14:30:00').lang, 'skip');
  assert.equal(langDetect.analyzeText('123,456.78%').lang, 'skip');
  assert.equal(langDetect.analyzeText('@elonmusk').lang, 'skip');
  assert.equal(langDetect.analyzeText('const total = items.reduce((a, b) => a + b, 0);').lang, 'skip');
});

test('resolveTranslationPair handles auto, en2zh, and zh2en properly', () => {
  // Auto mode: bidirectional
  const r1 = langDetect.resolveTranslationPair('Immersive translation works smoothly.', 'auto', 'en');
  assert.equal(r1.shouldTranslate, true);
  assert.equal(r1.targetLang, 'zh-CN');

  const r2 = langDetect.resolveTranslationPair('沉浸式双语翻译体验非常流畅。', 'auto', 'zh');
  assert.equal(r2.shouldTranslate, true);
  assert.equal(r2.targetLang, 'en');

  // en2zh skips Chinese paragraphs
  const r3 = langDetect.resolveTranslationPair('这段已经是中文不需要翻译', 'en2zh', 'en');
  assert.equal(r3.shouldTranslate, false);

  // zh2en skips English paragraphs
  const r4 = langDetect.resolveTranslationPair('This sentence is already in English.', 'zh2en', 'zh');
  assert.equal(r4.shouldTranslate, false);

  // Page primary language detection
  assert.equal(
    langDetect.detectPagePrimaryLang(['Hello world', 'Another English sentence', '一点中文']),
    'en'
  );
  assert.equal(
    langDetect.detectPagePrimaryLang(['中文科技新闻报道', '人工智能技术快速发展', 'AI']),
    'zh'
  );
});

// ------------------------------------------------------------
// 3. Multi-Engine Translator, Batching, Fallbacks & LRU Cache
// ------------------------------------------------------------
test('Google translator batches cleanly, caches results, and falls back on delimiter mismatch', async () => {
  clearTranslationCache();
  const originalFetch = globalThis.fetch;
  let fetchCalls = 0;

  try {
    // Batch success case
    globalThis.fetch = async () => {
      fetchCalls++;
      return {
        ok: true,
        status: 200,
        json: async () => [[['第一段译文' + _internal.GOOGLE_SEP_TOKEN + '第二段译文', 'orig']]]
      };
    };

    const settings = mergeSettings({ engine: 'google' });
    const items = [
      { id: '0', text: 'First paragraph.', sourceLang: 'en', targetLang: 'zh-CN' },
      { id: '1', text: 'Second paragraph.', sourceLang: 'en', targetLang: 'zh-CN' }
    ];

    const res1 = await translateItems(items, settings);
    assert.equal(fetchCalls, 1);
    assert.equal(res1[0].translatedText, '第一段译文');
    assert.equal(res1[1].translatedText, '第二段译文');
    assert.equal(res1[0].cached, false);

    // Second call should hit LRU cache with 0 additional fetches
    const res2 = await translateItems(items, settings);
    assert.equal(fetchCalls, 1);
    assert.equal(res2[0].cached, true);
    assert.equal(res2[1].cached, true);

    // Delimiter mismatch -> automatic fallback to individual requests
    clearTranslationCache();
    fetchCalls = 0;
    globalThis.fetch = async (_url, opts) => {
      fetchCalls++;
      const body = String(opts?.body || '');
      if (fetchCalls === 1) {
        // Simulate Google dropping separator
        return {
          ok: true,
          status: 200,
          json: async () => [[['被合并的异常结果', 'orig']]]
        };
      }
      const q = new URLSearchParams(body).get('q');
      return {
        ok: true,
        status: 200,
        json: async () => [[[`译:${q}`, q]]]
      };
    };

    const res3 = await translateItems(items, settings);
    assert.equal(fetchCalls, 3); // 1 failed batch + 2 single fallbacks
    assert.equal(res3[0].translatedText, '译:First paragraph.');
    assert.equal(res3[1].translatedText, '译:Second paragraph.');
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('OpenAI translator parses JSON batches (including markdown fences) and enforces API key for remote hosts', async () => {
  clearTranslationCache();
  const originalFetch = globalThis.fetch;

  try {
    // Missing key on remote endpoint should reject cleanly
    const noKeySettings = mergeSettings({
      engine: 'openai',
      openai: { baseUrl: 'https://api.deepseek.com/v1/chat/completions', apiKey: '', model: 'deepseek-chat' }
    });
    await assert.rejects(
      () => translateItems([{ id: '0', text: 'Hello', sourceLang: 'en', targetLang: 'zh-CN' }], noKeySettings),
      /API Key/
    );

    // Local Ollama works without API key & parses fenced JSON
    let capturedHeaders = null;
    globalThis.fetch = async (_url, opts) => {
      capturedHeaders = opts.headers;
      return {
        ok: true,
        status: 200,
        json: async () => ({
          choices: [
            {
              message: {
                content: '```json\n{"translations": ["你好世界", "再见朋友"]}\n```'
              }
            }
          ]
        })
      };
    };

    const ollamaSettings = mergeSettings({
      engine: 'openai',
      openai: { baseUrl: 'http://localhost:11434/v1/chat/completions', apiKey: '', model: 'qwen2.5:7b' }
    });
    const res = await translateItems(
      [
        { id: 'a', text: 'Hello world', sourceLang: 'en', targetLang: 'zh-CN' },
        { id: 'b', text: 'Goodbye friend', sourceLang: 'en', targetLang: 'zh-CN' }
      ],
      ollamaSettings
    );

    assert.equal(capturedHeaders.Authorization, undefined);
    assert.equal(res[0].translatedText, '你好世界');
    assert.equal(res[1].translatedText, '再见朋友');
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('DeepL translator automatically selects Free (:fx) vs Pro endpoint', async () => {
  clearTranslationCache();
  const originalFetch = globalThis.fetch;
  const calledUrls = [];

  try {
    globalThis.fetch = async (url) => {
      calledUrls.push(url);
      return {
        ok: true,
        status: 200,
        json: async () => ({ translations: [{ text: '你好' }] })
      };
    };

    await translateItems(
      [{ id: '1', text: 'Hello', sourceLang: 'en', targetLang: 'zh-CN' }],
      mergeSettings({ engine: 'deepl', deepl: { apiKey: 'test-key:fx' } })
    );
    clearTranslationCache();
    await translateItems(
      [{ id: '2', text: 'Hello', sourceLang: 'en', targetLang: 'zh-CN' }],
      mergeSettings({ engine: 'deepl', deepl: { apiKey: 'pro-key-123' } })
    );

    assert.equal(calledUrls[0], 'https://api-free.deepl.com/v2/translate');
    assert.equal(calledUrls[1], 'https://api.deepl.com/v2/translate');
  } finally {
    globalThis.fetch = originalFetch;
  }
});
