/**
 * MV3 Background Service Worker
 * Handles translation requests (bypassing page CORS), context menus, shortcuts, badge state, and settings sync.
 */

import { getSettings, saveSettings } from '../shared/storage.js';
import { translateItems, clearTranslationCache } from './translators.js';

const MENU_IDS = {
  TOGGLE_PAGE: 'ibt-menu-toggle-page',
  TOGGLE_MODE: 'ibt-menu-toggle-mode',
  TRANSLATE_SELECTION: 'ibt-menu-translate-selection'
};

function setupContextMenus() {
  chrome.contextMenus.removeAll(() => {
    chrome.contextMenus.create({
      id: MENU_IDS.TOGGLE_PAGE,
      title: '译境：切换网页双语翻译 (Alt+A)',
      contexts: ['page', 'frame']
    });
    chrome.contextMenus.create({
      id: MENU_IDS.TOGGLE_MODE,
      title: '译境：切换双语对照 / 仅译文 (Alt+S)',
      contexts: ['page', 'frame']
    });
    chrome.contextMenus.create({
      id: MENU_IDS.TRANSLATE_SELECTION,
      title: '译境：翻译选中文本',
      contexts: ['selection']
    });
  });
}

chrome.runtime.onInstalled.addListener(async () => {
  setupContextMenus();
  // Ensure default settings are initialized
  const settings = await getSettings();
  await saveSettings(settings);
});

chrome.runtime.onStartup.addListener(() => {
  setupContextMenus();
});

async function sendToTab(tabId, message) {
  if (!tabId) return null;
  try {
    return await chrome.tabs.sendMessage(tabId, message);
  } catch {
    return null;
  }
}

async function getActiveTab() {
  const tabs = await chrome.tabs.query({ active: true, currentWindow: true });
  return tabs[0] || null;
}

chrome.contextMenus.onClicked.addListener(async (info, tab) => {
  if (!tab?.id) return;
  if (info.menuItemId === MENU_IDS.TOGGLE_PAGE) {
    await sendToTab(tab.id, { type: 'TOGGLE_PAGE_TRANSLATE' });
  } else if (info.menuItemId === MENU_IDS.TOGGLE_MODE) {
    await sendToTab(tab.id, { type: 'TOGGLE_DISPLAY_MODE' });
  } else if (info.menuItemId === MENU_IDS.TRANSLATE_SELECTION && info.selectionText) {
    await sendToTab(tab.id, {
      type: 'TRANSLATE_SELECTION_TEXT',
      text: info.selectionText
    });
  }
});

chrome.commands.onCommand.addListener(async (command) => {
  const tab = await getActiveTab();
  if (!tab?.id) return;
  if (command === 'toggle-translate') {
    await sendToTab(tab.id, { type: 'TOGGLE_PAGE_TRANSLATE' });
  } else if (command === 'toggle-display-mode') {
    await sendToTab(tab.id, { type: 'TOGGLE_DISPLAY_MODE' });
  }
});

function updateTabBadge(tabId, state) {
  if (!tabId) return;
  if (state === 'active') {
    chrome.action.setBadgeText({ tabId, text: '译' });
    chrome.action.setBadgeBackgroundColor({ tabId, color: '#2563eb' });
  } else if (state === 'loading') {
    chrome.action.setBadgeText({ tabId, text: '...' });
    chrome.action.setBadgeBackgroundColor({ tabId, color: '#0ea5e9' });
  } else if (state === 'error') {
    chrome.action.setBadgeText({ tabId, text: '!' });
    chrome.action.setBadgeBackgroundColor({ tabId, color: '#ef4444' });
  } else {
    chrome.action.setBadgeText({ tabId, text: '' });
  }
}

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (!message || typeof message !== 'object') return false;

  (async () => {
    try {
      switch (message.type) {
        case 'TRANSLATE_BATCH': {
          const settings = await getSettings();
          const items = Array.isArray(message.items) ? message.items : [];
          const translated = await translateItems(items, settings);
          sendResponse({ ok: true, results: translated });
          break;
        }

        case 'TRANSLATE_SINGLE': {
          const settings = await getSettings();
          const [result] = await translateItems(
            [
              {
                id: 'single',
                text: message.text,
                sourceLang: message.sourceLang || 'auto',
                targetLang: message.targetLang || 'zh-CN'
              }
            ],
            settings
          );
          sendResponse({
            ok: true,
            translatedText: result?.translatedText || '',
            cached: Boolean(result?.cached)
          });
          break;
        }

        case 'TEST_ENGINE': {
          const testSettings = message.settings || (await getSettings());
          const sample =
            message.sampleText ||
            'Immersive bilingual translation makes reading across languages effortless.';
          const start = Date.now();
          // Bypass cache by testing directly with a fresh call after clearing key or calling translateItems
          clearTranslationCache();
          const [result] = await translateItems(
            [{ id: 'test', text: sample, sourceLang: 'en', targetLang: 'zh-CN' }],
            testSettings
          );
          sendResponse({
            ok: true,
            translatedText: result?.translatedText || '',
            elapsedMs: Date.now() - start
          });
          break;
        }

        case 'GET_SETTINGS': {
          const settings = await getSettings();
          sendResponse({ ok: true, settings });
          break;
        }

        case 'SAVE_SETTINGS': {
          const next = await saveSettings(message.settings || {});
          if (message.clearCache) {
            clearTranslationCache();
          }
          sendResponse({ ok: true, settings: next });
          break;
        }

        case 'CLEAR_CACHE': {
          clearTranslationCache();
          sendResponse({ ok: true });
          break;
        }

        case 'UPDATE_BADGE': {
          if (sender.tab?.id) {
            updateTabBadge(sender.tab.id, message.state);
          }
          sendResponse({ ok: true });
          break;
        }

        case 'OPEN_OPTIONS': {
          chrome.runtime.openOptionsPage();
          sendResponse({ ok: true });
          break;
        }

        default:
          sendResponse({ ok: false, error: `Unknown message type: ${message.type}` });
      }
    } catch (err) {
      sendResponse({
        ok: false,
        error: err instanceof Error ? err.message : String(err)
      });
    }
  })();

  return true; // Keep message channel open for async response
});
