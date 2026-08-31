const $ = (selector) => document.querySelector(selector);

function formatTime(value, includeDate = false) {
  if (!value) return '—';
  const date = new Date(value);
  return includeDate ? date.toLocaleString() : date.toLocaleTimeString();
}

function renderEvent(event) {
  const row = document.createElement('div');
  row.className = `event ${event.ok === false ? 'error' : ''} ${event.type === 'auth' ? 'auth' : ''}`.trim();

  const time = document.createElement('span');
  time.className = 'time';
  time.textContent = formatTime(event.at);

  const method = document.createElement('span');
  method.className = 'method';
  method.textContent = event.method || event.type?.toUpperCase() || 'EVENT';

  const path = document.createElement('span');
  path.className = 'path';
  path.textContent = event.path || event.label || 'Extension event';

  const status = document.createElement('span');
  status.className = 'status';
  status.textContent = event.status ?? (event.latencyMs != null ? `${event.latencyMs} ms` : '');

  row.append(time, method, path, status);
  if (event.error) {
    const error = document.createElement('span');
    error.className = 'error-text';
    error.textContent = event.error;
    row.appendChild(error);
  }
  return row;
}

async function refresh() {
  const snapshot = await chrome.runtime.sendMessage({ kind: 'air-pro-debug-state' });
  if (!snapshot?.ok) return;
  const auth = snapshot.auth || {};
  $('#authBadge').textContent = auth.connected ? 'Connected' : 'Not connected';
  $('#authBadge').className = `badge ${auth.connected ? 'ok' : 'error'}`;
  $('#tokenInfo').textContent = auth.connected ? `Present · ${auth.tokenLength} characters` : 'Not captured';
  $('#capturedAt').textContent = formatTime(auth.capturedAt, true);
  $('#source').textContent = auth.source || '—';

  const events = [...(snapshot.events || [])].reverse();
  $('#eventCount').textContent = `${events.length} event${events.length === 1 ? '' : 's'}`;
  $('#empty').hidden = events.length > 0;
  const list = $('#events');
  list.replaceChildren(...events.map(renderEvent));
}

$('#refresh').addEventListener('click', refresh);
$('#clear').addEventListener('click', async () => {
  await chrome.runtime.sendMessage({ kind: 'air-pro-debug-clear' });
  await refresh();
});

await refresh();
setInterval(refresh, 3000);
