(function installAirProTokenCapture() {
  if (window.__airProTokenCaptureInstalled) return;
  window.__airProTokenCaptureInstalled = true;

  function isRingCentralApi(url) {
    try {
      return new URL(url, location.href).hostname === 'api.ringcentral.com';
    } catch (_error) {
      return false;
    }
  }

  function publish(value, sourceUrl) {
    const token = String(value || '').replace(/^bearer\s+/i, '').trim();
    if (token.length < 16) return;
    window.postMessage({
      type: 'air-pro-token',
      source: 'air-pro-token-capture',
      token,
      sourceUrl: sourceUrl || null,
      capturedAt: Date.now()
    }, location.origin);
  }

  const OriginalXHR = window.XMLHttpRequest;
  if (OriginalXHR?.prototype) {
    const originalOpen = OriginalXHR.prototype.open;
    const originalSetRequestHeader = OriginalXHR.prototype.setRequestHeader;

    OriginalXHR.prototype.open = function open(method, url) {
      this.__airProUrl = url;
      return originalOpen.apply(this, arguments);
    };

    OriginalXHR.prototype.setRequestHeader = function setRequestHeader(name, value) {
      if (String(name).toLowerCase() === 'authorization' && isRingCentralApi(this.__airProUrl)) {
        publish(value, this.__airProUrl);
      }
      return originalSetRequestHeader.apply(this, arguments);
    };
  }

  const originalFetch = window.fetch;
  if (typeof originalFetch === 'function') {
    window.fetch = function airProFetch(input, init) {
      try {
        const url = typeof input === 'string' ? input : input?.url;
        if (isRingCentralApi(url)) {
          const headers = new Headers(init?.headers || input?.headers || {});
          const authorization = headers.get('authorization');
          if (authorization) publish(authorization, url);
        }
      } catch (_error) {}
      return originalFetch.apply(this, arguments);
    };
  }
})();
