const TOKEN_KEY = 'airProToken';
const DEBUG_KEY = 'airProDebugEvents';
const CLAUDE_SETTINGS_KEY = 'airProClaudeSettings';
const API_ROOT = 'https://api.ringcentral.com/ai/nova/v1';
const ANTHROPIC_MESSAGES_URL = 'https://api.anthropic.com/v1/messages';
const MAX_DEBUG_EVENTS = 150;
let debugWindowId = null;

chrome.runtime.onInstalled.addListener(async () => {
  try {
    await chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: true });
  } catch (_error) {
    // Chrome 116+ supports this. The toolbar icon remains usable otherwise.
  }
});

async function latestPortalTab() {
  const tabs = await chrome.tabs.query({ url: 'https://assistant.ringcentral.com/*' });
  return tabs.sort((a, b) => (b.lastAccessed || 0) - (a.lastAccessed || 0))[0] || null;
}

function agentProfileUrl(workerId, versionId) {
  const worker = String(workerId || '');
  const version = String(versionId || '');
  if (!/^\d+$/.test(worker) || !/^\d+$/.test(version)) {
    throw new Error('Worker ID and version ID are required to refresh the agent profile.');
  }
  return `https://assistant.ringcentral.com/workers/${worker}/details/${version}/settings/profile`;
}

async function waitForTabComplete(tabId, timeoutMs = 15000) {
  return new Promise((resolve) => {
    let finished = false;
    const finish = (completed) => {
      if (finished) return;
      finished = true;
      clearTimeout(timeoutId);
      chrome.tabs.onUpdated.removeListener(listener);
      resolve(completed);
    };
    const listener = (updatedTabId, changeInfo) => {
      if (updatedTabId === tabId && changeInfo.status === 'complete') finish(true);
    };
    const timeoutId = setTimeout(() => finish(false), timeoutMs);
    chrome.tabs.onUpdated.addListener(listener);
  });
}

async function showAgentProfile(workerId, versionId) {
  const url = agentProfileUrl(workerId, versionId);
  let tab = await latestPortalTab();
  if (tab?.id) {
    tab = await chrome.tabs.update(tab.id, { url, active: true });
  } else {
    tab = await chrome.tabs.create({ url, active: true });
  }
  if (!tab?.id) throw new Error('Could not open the AIR Pro agent profile tab.');
  if (tab.windowId != null) await chrome.windows.update(tab.windowId, { focused: true });
  const loaded = tab.status === 'complete' || await waitForTabComplete(tab.id);
  if (loaded) await chrome.tabs.reload(tab.id, { bypassCache: true });
  await appendDebug({
    type: 'event',
    label: loaded ? 'Agent profile opened and refreshed after publish' : 'Agent profile opened after publish',
    workerId: String(workerId),
    versionId: String(versionId)
  });
  return { ok: true, tabId: tab.id, url, refreshed: loaded };
}

async function getTokenRecord() {
  const stored = await chrome.storage.session.get(TOKEN_KEY);
  return stored[TOKEN_KEY] || null;
}

function sanitizedSource(value) {
  try {
    const url = new URL(value);
    return `${url.origin}${url.pathname}`;
  } catch (_error) {
    return value ? '(non-URL source)' : null;
  }
}

async function appendDebug(event) {
  const stored = await chrome.storage.session.get(DEBUG_KEY);
  const events = Array.isArray(stored[DEBUG_KEY]) ? stored[DEBUG_KEY] : [];
  events.push({ id: crypto.randomUUID(), at: Date.now(), ...event });
  await chrome.storage.session.set({ [DEBUG_KEY]: events.slice(-MAX_DEBUG_EVENTS) });
}

async function debugSnapshot() {
  const [tokenRecord, stored] = await Promise.all([
    getTokenRecord(),
    chrome.storage.session.get(DEBUG_KEY)
  ]);
  return {
    auth: {
      connected: Boolean(tokenRecord?.token),
      tokenLength: tokenRecord?.token?.length || 0,
      capturedAt: tokenRecord?.capturedAt || null,
      source: sanitizedSource(tokenRecord?.sourceUrl)
    },
    events: Array.isArray(stored[DEBUG_KEY]) ? stored[DEBUG_KEY] : []
  };
}

async function openDebugWindow() {
  if (debugWindowId !== null) {
    try {
      await chrome.windows.update(debugWindowId, { focused: true });
      return { ok: true, windowId: debugWindowId, reused: true };
    } catch (_error) {
      debugWindowId = null;
    }
  }
  const created = await chrome.windows.create({
    url: chrome.runtime.getURL('debug/debug.html'),
    type: 'popup',
    width: 760,
    height: 760,
    focused: true
  });
  debugWindowId = created.id ?? null;
  await appendDebug({ type: 'event', label: 'Debug window opened' });
  return { ok: true, windowId: debugWindowId, reused: false };
}

chrome.windows.onRemoved.addListener((windowId) => {
  if (windowId === debugWindowId) debugWindowId = null;
});

function safeApiPath(path) {
  const value = String(path || '');
  if (!value.startsWith('/')) throw new Error('Nova API path must start with /.');
  if (value.includes('://') || value.includes('..')) throw new Error('Invalid Nova API path.');
  return value;
}

async function novaRequest(message) {
  const startedAt = Date.now();
  const tokenRecord = await getTokenRecord();
  if (!tokenRecord?.token) {
    const result = {
      ok: false,
      status: 401,
      error: 'No RingCentral session token captured. Open AIR Pro and refresh the page.'
    };
    await appendDebug({ type: 'api', method: message.method || 'GET', path: String(message.path || ''), status: 401, ok: false, latencyMs: Date.now() - startedAt, error: result.error });
    return result;
  }

  let path;
  try {
    path = safeApiPath(message.path);
  } catch (error) {
    const result = { ok: false, status: null, error: String(error?.message || error) };
    await appendDebug({ type: 'api', method: message.method || 'GET', path: '(rejected path)', status: null, ok: false, latencyMs: Date.now() - startedAt, error: result.error });
    return result;
  }
  const url = new URL(API_ROOT + path);
  for (const [key, value] of Object.entries(message.query || {})) {
    if (value !== undefined && value !== null) url.searchParams.set(key, String(value));
  }

  const headers = {
    Accept: 'application/json',
    Authorization: `Bearer ${tokenRecord.token}`
  };
  const options = { method: message.method || 'GET', headers };
  if (message.body !== undefined && message.body !== null) {
    headers['Content-Type'] = 'application/json';
    options.body = JSON.stringify(message.body);
  }

  try {
    const response = await fetch(url, options);
    const text = await response.text();
    let body = text;
    try { body = text ? JSON.parse(text) : null; } catch (_error) {}
    const result = { ok: response.ok, status: response.status, body };
    await appendDebug({
      type: 'api',
      method: options.method,
      path,
      status: response.status,
      ok: response.ok,
      latencyMs: Date.now() - startedAt,
      error: response.ok ? null : (body?.errors?.[0]?.message || body?.message || null)
    });
    return result;
  } catch (error) {
    const result = { ok: false, status: null, error: String(error?.message || error) };
    await appendDebug({ type: 'api', method: options.method, path, status: null, ok: false, latencyMs: Date.now() - startedAt, error: result.error });
    return result;
  }
}

async function claudeRequest(message) {
  const startedAt = Date.now();
  const stored = await chrome.storage.local.get(CLAUDE_SETTINGS_KEY);
  const settings = stored[CLAUDE_SETTINGS_KEY] || {};
  if (!settings.enabled) return { ok: false, error: 'Claude chat is not enabled.' };
  if (!settings.apiKey) return { ok: false, error: 'Add an Anthropic API key in Claude settings.' };

  const model = String(settings.model || 'claude-sonnet-4-20250514').trim();
  const messages = (Array.isArray(message.messages) ? message.messages : [])
    .filter((entry) => ['user', 'assistant'].includes(entry?.role) && typeof entry?.text === 'string')
    .slice(-16)
    .map((entry) => ({ role: entry.role, content: entry.text.slice(0, 6000) }));
  if (!messages.length || messages[messages.length - 1].role !== 'user') {
    return { ok: false, error: 'Claude requires a user message.' };
  }

  const setupContext = message.setupContext && typeof message.setupContext === 'object'
    ? message.setupContext
    : {};
  const system = [
    'You are the conversational assistant inside AIR Pro Setup Assist for RingCentral.',
    'Be concise, helpful, and explicit about uncertainty.',
    'Never claim that an agent, skill, calendar event, order, phone assignment, or publish operation succeeded unless the supplied setup context says it did.',
    'Account-changing actions must be completed through explicit user-triggered controls in Setup Assist.',
    'For requests to list agents or describe a named agent, tell the user that live Nova data is handled by the built-in chat command.',
    `Current non-secret setup context: ${JSON.stringify(setupContext)}`
  ].join('\n');

  try {
    const response = await fetch(ANTHROPIC_MESSAGES_URL, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-api-key': settings.apiKey,
        'anthropic-version': '2023-06-01',
        'anthropic-dangerous-direct-browser-access': 'true'
      },
      body: JSON.stringify({ model, max_tokens: 700, system, messages })
    });
    const body = await response.json().catch(() => ({}));
    const text = Array.isArray(body.content)
      ? body.content.filter((block) => block?.type === 'text').map((block) => block.text).join('\n').trim()
      : '';
    const error = response.ok ? null : (body?.error?.message || `Claude returned ${response.status}.`);
    await appendDebug({
      type: 'llm',
      method: 'CLAUDE',
      path: model,
      status: response.status,
      ok: response.ok,
      latencyMs: Date.now() - startedAt,
      error
    });
    if (!response.ok) return { ok: false, status: response.status, error };
    if (!text) return { ok: false, status: response.status, error: 'Claude returned no text.' };
    return { ok: true, status: response.status, text };
  } catch (error) {
    const detail = String(error?.message || error);
    await appendDebug({ type: 'llm', method: 'CLAUDE', path: model, status: null, ok: false, latencyMs: Date.now() - startedAt, error: detail });
    return { ok: false, status: null, error: detail };
  }
}

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (!message?.kind) return;

  if (message.kind === 'air-pro-token') {
    Promise.all([
      chrome.storage.session.set({
        [TOKEN_KEY]: {
          token: message.token,
          sourceUrl: message.sourceUrl || null,
          capturedAt: message.capturedAt || Date.now()
        }
      }),
      appendDebug({
        type: 'auth',
        label: 'AIR Pro session token captured',
        tokenLength: String(message.token || '').length,
        source: sanitizedSource(message.sourceUrl)
      })
    ]).then(() => sendResponse({ ok: true }));
    return true;
  }

  if (message.kind === 'air-pro-auth-status') {
    getTokenRecord().then((record) => sendResponse({
      ok: Boolean(record?.token),
      capturedAt: record?.capturedAt || null,
      sourceUrl: record?.sourceUrl || null
    }));
    return true;
  }

  if (message.kind === 'air-pro-api') {
    novaRequest(message).then(sendResponse);
    return true;
  }

  if (message.kind === 'air-pro-claude-chat') {
    claudeRequest(message).then(sendResponse);
    return true;
  }

  if (message.kind === 'air-pro-open-debug') {
    openDebugWindow()
      .then(sendResponse)
      .catch((error) => sendResponse({ ok: false, error: String(error?.message || error) }));
    return true;
  }

  if (message.kind === 'air-pro-show-agent-profile') {
    showAgentProfile(message.workerId, message.versionId)
      .then(sendResponse)
      .catch((error) => sendResponse({ ok: false, error: String(error?.message || error) }));
    return true;
  }

  if (message.kind === 'air-pro-debug-state') {
    debugSnapshot().then((snapshot) => sendResponse({ ok: true, ...snapshot }));
    return true;
  }

  if (message.kind === 'air-pro-debug-clear') {
    chrome.storage.session.set({ [DEBUG_KEY]: [] })
      .then(() => sendResponse({ ok: true }));
    return true;
  }

  if (message.kind === 'air-pro-open-side-panel') {
    (async () => {
      try {
        const tab = sender.tab || await latestPortalTab();
        if (!tab?.windowId) throw new Error('Open assistant.ringcentral.com first.');
        await chrome.sidePanel.open({ windowId: tab.windowId });
        sendResponse({ ok: true });
      } catch (error) {
        sendResponse({ ok: false, error: String(error?.message || error) });
      }
    })();
    return true;
  }

  if (message.kind === 'air-pro-open-portal') {
    chrome.tabs.create({ url: message.url || 'https://assistant.ringcentral.com/' })
      .then((tab) => sendResponse({ ok: true, tabId: tab.id }))
      .catch((error) => sendResponse({ ok: false, error: String(error?.message || error) }));
    return true;
  }
});
