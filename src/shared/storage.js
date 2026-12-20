/**
 * Chrome storage helper (ESM - used by Service Worker, Popup, Options)
 */

import { STORAGE_KEY, mergeSettings } from './constants.js';

export async function getSettings() {
  try {
    const result = await chrome.storage.sync.get(STORAGE_KEY);
    return mergeSettings(result[STORAGE_KEY]);
  } catch (err) {
    // Fallback to local storage if sync quota or availability fails
    try {
      const result = await chrome.storage.local.get(STORAGE_KEY);
      return mergeSettings(result[STORAGE_KEY]);
    } catch {
      return mergeSettings(null);
    }
  }
}

export async function saveSettings(partialOrFull) {
  const current = await getSettings();
  const next = mergeSettings({
    ...current,
    ...partialOrFull,
    openai: {
      ...current.openai,
      ...(partialOrFull.openai || {})
    },
    deepl: {
      ...current.deepl,
      ...(partialOrFull.deepl || {})
    }
  });
  await chrome.storage.sync.set({ [STORAGE_KEY]: next });
  return next;
}

export function normalizeDomain(urlOrHost) {
  if (!urlOrHost) return '';
  try {
    const host = urlOrHost.includes('://') ? new URL(urlOrHost).hostname : urlOrHost;
    return host.toLowerCase().replace(/^www\./, '').trim();
  } catch {
    return String(urlOrHost).toLowerCase().replace(/^www\./, '').trim();
  }
}

export async function setDomainRule(domain, rule) {
  const clean = normalizeDomain(domain);
  if (!clean) return getSettings();
  const current = await getSettings();
  const always = current.alwaysTranslateDomains.filter((d) => d !== clean);
  const never = current.neverTranslateDomains.filter((d) => d !== clean);

  if (rule === 'always') {
    always.push(clean);
  } else if (rule === 'never') {
    never.push(clean);
  }
  return saveSettings({
    alwaysTranslateDomains: always,
    neverTranslateDomains: never
  });
}
