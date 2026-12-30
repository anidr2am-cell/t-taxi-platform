'use strict';
// Shared by the static landing and blog. Never stores marketing data before consent.
(() => {
  const consentKey = 'tride_analytics_consent';
  const keys = ['tride_marketing_first_touch', 'tride_marketing_last_touch'];
  const fields = ['source', 'medium', 'campaign', 'content', 'term'];
  const ttl = 90 * 86400000;
  const read = key => { try { return localStorage.getItem(key); } catch { return null; } };
  const remove = key => { try { localStorage.removeItem(key); } catch {} };
  const valid = value => typeof value === 'string' && /^[a-zA-Z0-9._-]{1,150}$/.test(value)
    && !/^\+?[0-9\s()-]{7,20}$/.test(value) ? value : null;
  const customerPath = path => /^\/(?:$|(?:en|th|ja|zh|zh-TW|ru)\/?$|booking\/?$|blog(?:\/|$))/.test(path);
  function stored(key) {
    try {
      const touch = JSON.parse(read(key));
      if (!touch || !Number.isFinite(Date.parse(touch.expires_at)) || Date.parse(touch.expires_at) <= Date.now()
          || !customerPath(touch.landing_page || '')) { remove(key); return null; }
      return touch;
    } catch { remove(key); return null; }
  }
  function incoming() {
    const params = new URLSearchParams(location.search), touch = {};
    for (const field of fields) { const value = valid(params.get('utm_' + field)); if (value) touch[field] = value; }
    return touch;
  }
  // Keep in sync with MarketingAttributionSanitizer. No search/ad inference.
  const referrals = new Map(Object.entries({
    'com.google.android.googlequicksearchbox': 'google_app',
    'com.google.android.apps.maps': 'google_maps',
    'maps.google.com': 'google_maps',
    'google.com': 'google',
    'www.google.com': 'google',
    'www.google.co.kr': 'google',
    'www.google.co.th': 'google',
    'www.google.co.jp': 'google',
    'www.google.com.tw': 'google',
    'www.google.co.uk': 'google',
    'www.google.com.au': 'google',
    'www.google.de': 'google',
    'www.google.fr': 'google',
    'www.google.ca': 'google',
    'www.google.com.sg': 'google',
    'daum.net': 'daum',
    'www.daum.net': 'daum',
    'm.daum.net': 'daum',
    'search.daum.net': 'daum',
    'm.search.daum.net': 'daum',
    'naver.com': 'naver',
    'www.naver.com': 'naver',
    'm.naver.com': 'naver',
    'search.naver.com': 'naver',
    'm.search.naver.com': 'naver',
    'blog.naver.com': 'naver',
    'm.blog.naver.com': 'naver',
    'cafe.naver.com': 'naver',
    'm.cafe.naver.com': 'naver',
    'facebook.com': 'facebook',
    'www.facebook.com': 'facebook',
    'l.facebook.com': 'facebook',
    'lm.facebook.com': 'facebook',
    'm.facebook.com': 'facebook',
    'l.instagram.com': 'instagram',
    'www.instagram.com': 'instagram',
    'instagram.com': 'instagram',
    'youtube.com': 'youtube',
    'www.youtube.com': 'youtube',
    'm.youtube.com': 'youtube',
    'youtu.be': 'youtube',
    'www.bing.com': 'bing',
    'bing.com': 'bing',
    'yandex.ru': 'yandex',
    'yandex.com': 'yandex',
    'chatgpt.com': 'chatgpt',
    'chat.openai.com': 'chatgpt',
    'claude.ai': 'claude',
    'gemini.google.com': 'gemini',
    'perplexity.ai': 'perplexity',
    'www.perplexity.ai': 'perplexity',
  }));
  // A fragment is not sent in the HTTP request. Never relay paths, queries
  // or user identifiers. Accept a relay only from another customer page.
  function pendingReferral() {
    try {
      const ref = new URL(document.referrer);
      if (ref.origin !== location.origin) return referrals.get(ref.hostname);
      const label = location.hash.match(/^#tride_ref=([a-z_]+)$/)?.[1];
      if (customerPath(ref.pathname) && [...referrals.values()].includes(label)) return label;
    } catch {}
    return undefined;
  }
  // When consent is readable but writes fail, reuse the safe internal relay.
  let relayOnFailure = false;
  function save(key, touch) {
    const value = JSON.stringify(touch);
    try {
      localStorage.setItem(key, value);
      if (read(key) !== value) relayOnFailure = true;
    } catch { relayOnFailure = true; }
  }
  function capture() {
    relayOnFailure = false;
    if (read(consentKey) === 'denied') { keys.forEach(remove); return; }
    if (read(consentKey) !== 'granted' || !customerPath(location.pathname)) return;
    const now = Date.now(), touch = {schema_version: 2, ...incoming(), landing_page: location.pathname,
      captured_at: new Date(now).toISOString(), expires_at: new Date(now + ttl).toISOString()};
    let internal = false;
    try {
      const ref = new URL(document.referrer);
      internal = ref.origin === location.origin;
      if (!internal && /^[a-z0-9.-]{1,255}$/.test(ref.hostname)
          && !['kauth.kakao.com', 'access.line.me', 'accounts.google.com'].includes(ref.hostname)) touch.referrer_host = ref.hostname;
    } catch {}
    try {
      const referral = referrals.get(touch.referrer_host) || (internal && pendingReferral());
      if (referral && !fields.some(f => touch[f])) {
        touch.source = referral;
        touch.medium = 'referral';
      }
      const first = stored(keys[0]), last = stored(keys[1]);
      if (!first) save(keys[0], touch);
      // Same-site article/locale navigation must not replace an external campaign.
      if (fields.some(f => touch[f]) && (!internal || !last)) save(keys[1], touch);
    } catch {}
  }
  function decorateUrl(raw, navigating = true) {
    const url = new URL(raw, location.href);
    if (url.origin !== location.origin || !customerPath(url.pathname)) return url.href;
    if (url.hash.startsWith('#tride_ref=')) url.hash = '';
    if (read(consentKey) === 'denied') {
      fields.forEach(f => url.searchParams.delete('utm_' + f));
    } else if (relayOnFailure || read(consentKey) !== 'granted') {
      // Carry only allowlisted campaign labels through navigation; no storage or network tracking.
      if (!fields.some(f => url.searchParams.has('utm_' + f))) {
        for (const [field, value] of Object.entries(incoming())) url.searchParams.set('utm_' + field, value);
      }
      if (navigating && !url.hash && customerPath(location.pathname)
          && !fields.some(f => url.searchParams.has('utm_' + f))) {
        const label = pendingReferral();
        if (label) url.hash = 'tride_ref=' + label;
      }
    }
    return url.href;
  }
  function campaignParams() {
    if (read(consentKey) !== 'granted' || !customerPath(location.pathname)) return {};
    // Saved touches belong to bookings. Only this URL can override GA4 acquisition.
    const touch = incoming();
    const names = {source:'campaign_source', medium:'campaign_medium', campaign:'campaign_name', content:'campaign_content', term:'campaign_term'};
    return Object.fromEntries(fields.filter(f => valid(touch[f])).map(f => [names[f], touch[f]]));
  }
  window.trideMarketing = {capture, decorateUrl, campaignParams};
  capture();
  function decorateLinks() {
    document.querySelectorAll('a[href]').forEach(a => {
      try { a.href = decorateUrl(a.href, false); } catch {}
    });
  }
  decorateLinks();
  // Refresh after consent changes and support dynamically inserted customer links.
  document.addEventListener('click', event => {
    const a = event.target.closest('a[href]');
    if (a) { try {
      const url = new URL(decorateUrl(a.href));
      // Every deliberate new-booking click gets its own draft scope. Reload and
      // back navigation keep that scope, so they retain the current input.
      if (url.origin === location.origin && url.pathname === '/booking') {
        const entry = window.crypto?.randomUUID?.() || `${Date.now()}-${Math.random().toString(36).slice(2)}`;
        url.searchParams.set('entry', entry);
      }
      a.href = url.href;
    } catch {} }
  }, true);
})();
