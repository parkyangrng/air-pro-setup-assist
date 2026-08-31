import assert from 'node:assert/strict';
import { readFile, access } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const manifest = JSON.parse(await readFile(resolve(root, 'manifest.json'), 'utf8'));

assert.equal(manifest.manifest_version, 3);
assert.equal(manifest.background.type, 'module');
assert.ok(manifest.permissions.includes('sidePanel'));
assert.ok(manifest.host_permissions.includes('https://api.ringcentral.com/*'));

const required = [
  manifest.background.service_worker,
  manifest.side_panel.default_path,
  'debug/debug.html',
  'debug/debug.css',
  'debug/debug.js',
  ...manifest.content_scripts.flatMap((script) => [...script.js, ...(script.css || [])]),
  ...Object.values(manifest.icons)
];
await Promise.all(required.map((path) => access(resolve(root, path))));

const sourceFiles = [
  'background.js',
  'content/content.js',
  'content/token-capture.js',
  'shared/payload-builders.js',
  'shared/agent-chat.js',
  'shared/chat-intents.js',
  'sidepanel/sidepanel.js'
];
for (const path of sourceFiles) {
  const source = await readFile(resolve(root, path), 'utf8');
  assert.doesNotMatch(source, /Authorization:\s*Bearer\s+[A-Za-z0-9._-]{20,}/i, `${path} contains a hard-coded bearer token`);
  assert.doesNotMatch(source, /verificationToken|secretKey\s*[:=]/, `${path} contains HAR-only secret fields`);
}

console.log(`Validated AIR Pro Setup Assist ${manifest.version}: ${required.length} referenced files found; no embedded session secrets.`);
