'use strict';
(() => {
  const id = document.currentScript.dataset.ga;
  if (location.origin !== 'https://trider.taxi' || !/^G-[A-Z0-9]+$/.test(id)) return;
  const language = document.documentElement.lang;
  const copy = {
    ko:['방문과 예약 버튼 클릭 분석을 위한 쿠키를 허용하시겠어요?', '허용', '거부', '쿠키 설정'],
    en:['Allow analytics cookies for visits and booking clicks?', 'Allow', 'Decline', 'Cookie settings'],
    ja:['訪問と予約ボタンのクリックを分析するCookieを許可しますか？','許可','拒否','Cookie設定'],
    ru:['Разрешить cookies для анализа посещений и нажатий на кнопку бронирования?', 'Разрешить','Отклонить','Настройки cookies'],
    zh:['允许使用 Cookie 分析访问及预订按钮点击吗？','允许','拒绝','Cookie 设置'],
    'zh-TW':['允許使用 Cookie 分析瀏覽及預訂按鈕點擊嗎？','允許','拒絕','Cookie 設定'],
    th:['อนุญาตคุกกี้เพื่อวิเคราะห์การเข้าชมและการคลิกจองหรือไม่','อนุญาต','ปฏิเสธ','ตั้งค่าคุกกี้']
  };
  const labels = copy[language === 'zh-Hans' ? 'zh' : language] || copy.en;
  const key = 'tride_analytics_consent';
  function read() { try { return localStorage.getItem(key); } catch { return null; } }
  const box = document.createElement('aside');
  box.className = 'blog-consent';
  box.textContent = labels[0];
  function button(parent, label, action) {
    const el = document.createElement('button');
    el.type = 'button';
    el.textContent = label;
    el.addEventListener('click', action);
    parent.append(el);
  }
  button(box, labels[1], () => save('granted'));
  button(box, labels[2], () => save('denied'));
  document.querySelector('header').after(box);
  button(document.querySelector('footer'), labels[3], () => { box.hidden = false; box.scrollIntoView(); });
  let initialized = false;
  function sync() {
    const value = read();
    box.hidden = ['denied','granted'].includes(value);
    window['ga-disable-' + id] = value !== 'granted';
    if (initialized) {
      window.gtag('consent','update',{analytics_storage:value === 'granted' ? 'granted' : 'denied'});
      return;
    }
    if (value !== 'granted') return;
    initialized = true;
    window.dataLayer = window.dataLayer || [];
    window.gtag = window.gtag || function(){ window.dataLayer.push(arguments); };
    window.gtag('consent','default',{analytics_storage:'granted',ad_storage:'denied',ad_user_data:'denied',ad_personalization:'denied'});
    window.gtag('js',new Date());
    let referrer = '';
    try { referrer = new URL(document.referrer).origin; } catch {}
    window.gtag('config',id,{send_page_view:true,page_location:location.origin + location.pathname,
      page_referrer:referrer, ...window.trideMarketing?.campaignParams()});
    const script = document.createElement('script');
    script.src = 'https://www.googletagmanager.com/gtag/js?id=' + id;
    script.async = true;
    document.head.append(script);
  }
  function save(value) {
    try { localStorage.setItem(key,value); } catch { return; }
    window.trideMarketing?.capture();
    sync();
  }
  window.addEventListener('storage', e => { if (!e.key || e.key === key) sync(); });
  window.addEventListener('pageshow', e => { if (e.persisted) sync(); });
  document.addEventListener('click', e => {
    if (!initialized || read() !== 'granted' || e.defaultPrevented) return;
    const a = e.target.closest('a[href]');
    if (!a) return;
    const url = new URL(a.href);
    if (url.origin !== location.origin || url.pathname !== '/booking') return;
    const service = url.searchParams.get('service');
    window.gtag('event','blog_booking_click',{language,transport_type:'beacon',
      service_type:['AIRPORT_PICKUP','AIRPORT_DROPOFF','CITY_TRANSFER','GOLF_TRANSFER'].includes(service) ? service : 'other'});
  });
  sync();
})();
