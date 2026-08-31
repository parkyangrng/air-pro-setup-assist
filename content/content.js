(function installAirProLauncher() {
  if (window.__airProLauncherInstalled) return;
  window.__airProLauncherInstalled = true;

  const script = document.createElement('script');
  script.src = chrome.runtime.getURL('content/token-capture.js');
  script.async = false;
  script.onload = () => script.remove();
  (document.head || document.documentElement).appendChild(script);

  window.addEventListener('message', (event) => {
    if (event.origin !== location.origin) return;
    if (event.data?.source !== 'air-pro-token-capture' || event.data?.type !== 'air-pro-token') return;
    chrome.runtime.sendMessage({
      kind: 'air-pro-token',
      token: event.data.token,
      sourceUrl: event.data.sourceUrl,
      capturedAt: event.data.capturedAt
    }).catch(() => {});
  });

  function mount() {
    if (document.getElementById('air-pro-launcher')) return;
    const button = document.createElement('button');
    button.id = 'air-pro-launcher';
    button.type = 'button';
    button.innerHTML = '<span aria-hidden="true">✦</span><span>AIR Pro setup</span>';
    button.title = 'Open AIR Pro Setup Assist';
    button.addEventListener('click', () => {
      chrome.runtime.sendMessage({ kind: 'air-pro-open-side-panel' }).catch(() => {});
    });
    document.documentElement.appendChild(button);
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', mount, { once: true });
  } else {
    mount();
  }
})();
