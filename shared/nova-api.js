import { readableError } from './payload-builders.js';

export async function request(path, { method = 'GET', body, query } = {}) {
  const result = await chrome.runtime.sendMessage({
    kind: 'air-pro-api',
    path,
    method,
    body,
    query
  });
  if (!result?.ok) throw new Error(readableError(result));
  return result.body;
}

export function authStatus() {
  return chrome.runtime.sendMessage({ kind: 'air-pro-auth-status' });
}

export function openPortal(url = 'https://assistant.ringcentral.com/') {
  return chrome.runtime.sendMessage({ kind: 'air-pro-open-portal', url });
}

export function openDebugWindow() {
  return chrome.runtime.sendMessage({ kind: 'air-pro-open-debug' });
}

export async function showAgentProfile(workerId, versionId) {
  const result = await chrome.runtime.sendMessage({
    kind: 'air-pro-show-agent-profile',
    workerId,
    versionId
  });
  if (!result?.ok) throw new Error(result?.error || 'Could not refresh the agent profile.');
  return result;
}

export async function claudeChat(messages, setupContext) {
  const result = await chrome.runtime.sendMessage({
    kind: 'air-pro-claude-chat',
    messages,
    setupContext
  });
  if (!result?.ok) throw new Error(result?.error || 'Claude request failed.');
  return result.text;
}
