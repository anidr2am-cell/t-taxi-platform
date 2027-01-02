import { golfWidget } from './golf-budget.js';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';
import matter from 'gray-matter';
import { marked } from 'marked';

const BLOG_ORIGIN = 'https://trider.taxi';
const AUTHOR = 'TRider';
const CATEGORIES = ['airport', 'golf', 'travel', 'faq'];
const LANGUAGES = ['ko', 'en', 'ja', 'zh', 'zh-TW', 'ru', 'th'];
const HREFLANG = { ko: 'ko', en: 'en', ja: 'ja', zh: 'zh-Hans', 'zh-TW': 'zh-TW', ru: 'ru', th: 'th' };
const LANGUAGE_NAMES = { ko: '한국어', en: 'English', ja: '日本語', zh: '簡體中文', 'zh-TW': '繁體中文', ru: 'Русский', th: 'ไทย' };
// Traditional Chinese blog content uses the existing Chinese booking form.
const bookingLanguage = (lang) => lang;
const DEFAULT_OG_IMAGE = `${BLOG_ORIGIN}/blog/assets/og-default.png`;
const UI = {
  'zh-TW': { blog: '部落格', title: 'TRider 部落格｜繁體中文', intro: '泰國機場接送與芭達雅旅行資訊。', updated: '最後更新', related: '相關文章', categories: '分類', all: '所有文章', cta: '泰國機場接送', book: '預約車輛', support: '官方聯絡方式', supportUrl: '/zh-TW/#support' },
  ko: { blog: '블로그', title: 'TRider 블로그', intro: '태국 공항 이동과 여행에 필요한 정보를 확인하세요.', updated: '최종 업데이트', related: '관련 글', categories: '카테고리', all: '전체', cta: '✈️ 공항 이동 차량 · 24시간 예약', book: '지금 예약하기', support: '카카오톡 상담', supportUrl: 'https://open.kakao.com/o/suG4krMi' },
  en: { blog: 'Blog', title: 'TRider Blog', intro: 'Practical guides for airport transfers and travel in Thailand.', updated: 'Last updated', related: 'Related articles', categories: 'Categories', all: 'All posts', cta: '✈️ Fixed-price airport transfers · Book 24/7', book: 'Book now', support: 'WhatsApp', supportUrl: 'https://wa.me/66815693445' },
  ja: { blog: 'ブログ', title: 'TRiderブログ', intro: 'タイの空港送迎と旅行に役立つ情報をご案内します。', updated: '最終更新', related: '関連記事', categories: 'カテゴリー', all: 'すべての記事', cta: '✈️ 定額の空港送迎・24時間予約', book: '今すぐ予約', support: 'LINEで相談', supportUrl: 'https://lin.ee/55A9phq' },
  zh: { blog: '博客', title: 'TRider博客', intro: '查看泰国机场接送和旅行实用信息。', updated: '最后更新', related: '相关文章', categories: '分类', all: '全部文章', cta: '✈️ 固定价格机场接送 · 24小时预约', book: '立即预约', support: 'WhatsApp咨询', supportUrl: 'https://wa.me/66815693445' },
  ru: { blog: 'Блог', title: 'Блог TRider', intro: 'Практические советы о трансферах из аэропортов и поездках по Таиланду.', updated: 'Обновлено', related: 'Читайте также', categories: 'Категории', all: 'Все статьи', cta: '✈️ Трансферы в аэропорт и из аэропорта · Онлайн-бронирование', book: 'Забронировать на русском', support: 'WhatsApp', supportUrl: 'https://wa.me/66815693445' },
  th: { blog: 'บล็อก', title: 'บล็อก TRider', intro: 'ข้อมูลการเดินทางและบริการรับส่งสนามบินในประเทศไทย', updated: 'อัปเดตล่าสุด', related: 'บทความที่เกี่ยวข้อง', categories: 'หมวดหมู่', all: 'บทความทั้งหมด', cta: '✈️ รถรับส่งสนามบินราคาเหมาจ่าย · จองได้ 24 ชั่วโมง', book: 'จองเลย', support: 'WhatsApp', supportUrl: 'https://wa.me/66815693445' },
};
const SERVICE_CTA = {
  GOLF_TRANSFER: {
    ko: '⛳ 골프장 차량 이동 · 24시간 예약',
    en: '⛳ Golf course transfers · Book your vehicle 24/7',
    ja: '⛳ ゴルフ場への車両送迎・24時間予約',
    zh: '⛳ 高尔夫球场接送车辆 · 24小时预约',
    'zh-TW': '⛳ 高爾夫球場接送車輛',
    ru: '⛳ Трансфер на поле для гольфа · Онлайн-бронирование',
    th: '⛳ รถรับส่งสนามกอล์ฟ · จองรถออนไลน์',
  },
  AIRPORT_DROPOFF: {
    ko: '✈️ 공항 샌딩 차량 · 24시간 예약',
    en: '✈️ Transfers to the airport · Book your vehicle 24/7',
    ja: '✈️ 空港へのお送り・24時間予約',
    zh: '✈️ 送机车辆 · 24小时预约',
    ru: '✈️ Трансфер в аэропорт · Онлайн-бронирование',
    th: '✈️ รถรับส่งไปสนามบิน · จองรถออนไลน์',
  },
  AIRPORT_PICKUP: {
    ko: '✈️ 공항 도착 픽업 차량 · 24시간 예약',
    en: '✈️ Airport pickup · Book your vehicle 24/7',
    ja: '✈️ 空港到着時のお迎え・24時間予約',
    zh: '✈️ 接机车辆 · 24小时预约',
    ru: '✈️ Трансфер из аэропорта · Онлайн-бронирование',
    th: '✈️ รถรับจากสนามบิน · จองรถออนไลน์',
  },
};
const CATEGORY_LABELS = {
  'zh-TW': { airport: '機場', golf: '高爾夫', travel: '旅遊', faq: '常見問題' },
  ko: { airport: '공항', golf: '골프', travel: '여행', faq: '자주 묻는 질문' },
  en: { airport: 'Airport', golf: 'Golf', travel: 'Travel', faq: 'FAQ' },
  ja: { airport: '空港', golf: 'ゴルフ', travel: '旅行', faq: 'よくある質問' },
  zh: { airport: '机场', golf: '高尔夫', travel: '旅行', faq: '常见问题' },
  ru: { airport: 'Аэропорты', golf: 'Гольф', travel: 'Путешествия', faq: 'Вопросы и ответы' },
  th: { airport: 'สนามบิน', golf: 'กอล์ฟ', travel: 'ท่องเที่ยว', faq: 'คำถามที่พบบ่อย' },
};
const here = path.dirname(fileURLToPath(import.meta.url));
const postsDir = process.env.BLOG_POSTS_DIR ? path.resolve(process.env.BLOG_POSTS_DIR) : path.join(here, 'posts');
const distDir = process.env.BLOG_DIST_DIR ? path.resolve(process.env.BLOG_DIST_DIR) : path.join(here, 'dist');
const attributionBytes = fs.readFileSync(path.join(here, 'assets/marketing-attribution.js'));
const gaId = process.env.APP_ENV === 'production' && /^G-[A-Z0-9]+$/.test(process.env.GA4_MEASUREMENT_ID)
  ? process.env.GA4_MEASUREMENT_ID : '';
const eventBytes = fs.readFileSync(path.join(here, 'assets/blog-events.js'));
const eventAsset = 'blog-events.' + createHash('sha256').update(eventBytes).digest('hex').slice(0, 12) + '.js';
const attributionAsset = `marketing-attribution.${createHash('sha256').update(attributionBytes).digest('hex').slice(0, 12)}.js`;

const escapeHtml = (value = '') => String(value)
  .replaceAll('&', '&amp;')
  .replaceAll('<', '&lt;')
  .replaceAll('>', '&gt;')
  .replaceAll('"', '&quot;')
  .replaceAll("'", '&#39;');

const escapeJson = (value) => JSON.stringify(value).replaceAll('<', '\\u003c');
const asDate = (value, key, file) => {
  const raw = value instanceof Date ? value.toISOString().slice(0, 10) : String(value || '');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(raw)) throw new Error(`${file}: ${key} must be YYYY-MM-DD`);
  return raw;
};

function validatePost(data, file) {
  for (const key of ['title', 'description', 'slug', 'lang', 'category', 'date', 'updated']) {
    if (!data[key]) throw new Error(`${file}: missing frontmatter field ${key}`);
  }
  if (String(data.description).length > 160) throw new Error(`${file}: description must be 160 characters or fewer`);
  if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(data.slug)) throw new Error(`${file}: invalid slug`);
  if (!LANGUAGES.includes(data.lang)) throw new Error(`${file}: unsupported lang ${data.lang}`);
  if (data.bookingService && !['AIRPORT_PICKUP', 'AIRPORT_DROPOFF', 'CITY_TRANSFER', 'GOLF_TRANSFER'].includes(data.bookingService)) throw new Error(`${file}: unsupported bookingService`);
  if (!CATEGORIES.includes(data.category)) throw new Error(`${file}: unsupported category ${data.category}`);
  if ('travellerQuestion' in data || 'travellerAnswer' in data) {
    if (![data.travellerQuestion, data.travellerAnswer].every(v => typeof v === 'string' && v.trim())) {
      throw new Error(file + ': incomplete traveller question');
    }
  }
  if (data.cover && (!data.coverWidth || !data.coverHeight)) {
    throw new Error(`${file}: coverWidth and coverHeight are required with cover`);
  }
}

const renderer = new marked.Renderer();
renderer.image = ({ href, title, text }) => {
  const titleAttr = title ? ` title="${escapeHtml(title)}"` : '';
  return `<img src="${escapeHtml(href)}" alt="${escapeHtml(text)}" loading="lazy" decoding="async" width="1200" height="675"${titleAttr}>`;
};
marked.use({ renderer, gfm: true });

// Preserve a reader's language on booking links in article Markdown as well as CTAs.
function localizeBookingLinks(html, lang) {
  return html.replace(/href="([^"]+)"/g, (attribute, href) => {
    if (!href || href.startsWith('#') || href.startsWith('?')) return attribute;
    let url;
    try { url = new URL(href.replaceAll('&amp;', '&'), BLOG_ORIGIN); }
    catch { return attribute; }
    if (url.origin !== BLOG_ORIGIN || !['/', '/booking'].includes(url.pathname)) return attribute;
    url.pathname = '/booking';
    url.searchParams.set('lang', bookingLanguage(lang));
    return `href="${escapeHtml(url.pathname + url.search + url.hash)}"`;
  });
}

function readPosts() {
  const slugs = new Set();
  return fs.readdirSync(postsDir)
    .filter((name) => name.endsWith('.md'))
    .map((name) => {
      const file = path.join(postsDir, name);
      const parsed = matter(fs.readFileSync(file, 'utf8'));
      validatePost(parsed.data, name);
      if (slugs.has(parsed.data.slug)) throw new Error(`${name}: duplicate slug ${parsed.data.slug}`);
      slugs.add(parsed.data.slug);
      return {
        ...parsed.data,
        date: asDate(parsed.data.date, 'date', name),
        updated: asDate(parsed.data.updated, 'updated', name),
        content: parsed.content,
      };
    })
    .sort((a, b) => b.date.localeCompare(a.date));
}

function page({ title, description, canonical, lang = 'ko', body, image, jsonLd = [], alternates = '', bookingHref = `/booking?lang=${bookingLanguage(lang)}`, primaryCta }) {
  const ogImage = image ? new URL(image, BLOG_ORIGIN).href : DEFAULT_OG_IMAGE;
  return `<!doctype html>
<html lang="${escapeHtml(lang)}">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width,initial-scale=1">
  <title>${escapeHtml(title)}</title>
  <meta name="description" content="${escapeHtml(description)}">
  <link rel="canonical" href="${escapeHtml(canonical)}">
  ${alternates}
  <meta property="og:type" content="article">
  <meta property="og:site_name" content="TRider">
  <meta property="og:title" content="${escapeHtml(title)}">
  <meta property="og:description" content="${escapeHtml(description)}">
  <meta property="og:image" content="${escapeHtml(ogImage)}">
  <meta property="og:url" content="${escapeHtml(canonical)}">
  <meta name="twitter:card" content="summary_large_image">
  <meta name="twitter:title" content="${escapeHtml(title)}">
  <meta name="twitter:description" content="${escapeHtml(description)}">
  <meta name="twitter:image" content="${escapeHtml(ogImage)}">
  <link rel="icon" href="/favicon.png">
  <link rel="stylesheet" href="/blog/assets/blog.css">
  ${body.includes('data-golf-feed') ? '<link rel="stylesheet" href="/blog/assets/golf-budget-v1.css"><script type="module" src="/blog/assets/golf-budget-v2.js"></script>' : ''}
  <script defer src="/blog/assets/${attributionAsset}"></script>
  ${gaId ? `<script defer data-ga="${gaId}" src="/blog/assets/${eventAsset}"></script>` : ''}
  ${jsonLd.map((item) => `<script type="application/ld+json">${escapeJson(item)}</script>`).join('\n  ')}
</head>
<body>
  <header class="site-header"><div class="header-inner"><a class="brand" href="${listPath(lang)}">TRider</a><a class="book-button" href="${escapeHtml(primaryCta?.href || bookingHref)}">${escapeHtml(primaryCta?.label || UI[lang].book)}</a></div></header>
  ${lang === 'ru' ? '<p class="booking-language-note" lang="ru">Форма бронирования доступна на русском. Язык общения с поддержкой уточняйте при обращении.</p>' : ''}
  ${body}
  <footer>${lang === 'ko' ? '<a href="/">TRider 공항 택시 공식 홈페이지</a> · © TRider' : '© TRider · Thailand transfer guide'}</footer>
</body>
</html>\n`;
}

const postUrl = (post) => `${BLOG_ORIGIN}/blog/${post.slug}`;
const listPath = (lang) => lang === 'ko' ? '/blog/' : `/blog/lang/${lang}/`;
const categoryPath = (lang, category) => lang === 'ko' ? `/blog/category/${category}/` : `/blog/lang/${lang}/category/${category}/`;

function translationAlternates(post, translationGroups) {
  if (!post.translationKey) return [];
  return translationGroups.get(post.translationKey) || [];
}

function alternateLinks(posts) {
  if (posts.length < 2) return '';
  const links = posts.map((item) => `<link rel="alternate" hreflang="${HREFLANG[item.lang]}" href="${postUrl(item)}">`);
  const korean = posts.find((item) => item.lang === 'ko');
  if (korean) links.push(`<link rel="alternate" hreflang="x-default" href="${postUrl(korean)}">`);
  return links.join('\n  ');
}

function languageSwitcher(posts, currentLang) {
  if (posts.length < 2) return '';
  return `<nav class="language-switcher" aria-label="Translations">${posts.map((post) => post.lang === currentLang
    ? `<strong lang="${HREFLANG[post.lang]}">${LANGUAGE_NAMES[post.lang]}</strong>`
    : `<a lang="${HREFLANG[post.lang]}" hreflang="${HREFLANG[post.lang]}" href="/blog/${post.slug}">${LANGUAGE_NAMES[post.lang]}</a>`).join('')}</nav>`;
}

function relatedPosts(post, posts) {
  const selected = [];
  const add = (candidate) => {
    if (candidate && candidate.slug !== post.slug && !selected.some((item) => item.slug === candidate.slug)) selected.push(candidate);
  };
  for (const slug of Array.isArray(post.related) ? post.related : []) add(posts.find((item) => item.slug === slug && item.lang === post.lang));
  posts.filter((item) => item.lang === post.lang && item.category === post.category).forEach(add);
  posts.filter((item) => item.lang === post.lang).forEach(add);
  return selected.slice(0, 3);
}

function relatedBlock(post, posts) {
  const related = relatedPosts(post, posts);
  if (!related.length) return '';
  return `<aside class="related"><h2>${UI[post.lang].related}</h2><ul>${related.map((item) => `<li><a href="/blog/${item.slug}">${escapeHtml(item.title)}</a></li>`).join('')}</ul></aside>`;
}

function postCard(post) {
  return `<article class="post-card"><p class="eyebrow">${escapeHtml(CATEGORY_LABELS[post.lang][post.category])}</p><h2><a href="/blog/${escapeHtml(post.slug)}">${escapeHtml(post.title)}</a></h2><p>${escapeHtml(post.description)}</p><p class="updated">${UI[post.lang].updated}: <time datetime="${post.updated}">${post.updated}</time></p></article>`;
}

function write(relative, content) {
  const target = path.join(distDir, relative);
  fs.mkdirSync(path.dirname(target), { recursive: true });
  fs.writeFileSync(target, content);
}

function build() {
  const posts = readPosts();
  const translationGroups = new Map();
  for (const post of posts) {
    if (!post.translationKey) continue;
    const group = translationGroups.get(post.translationKey) || [];
    group.push(post);
    translationGroups.set(post.translationKey, group);
  }
  fs.rmSync(distDir, { recursive: true, force: true });
  fs.mkdirSync(distDir, { recursive: true });
  fs.cpSync(path.join(here, 'assets'), path.join(distDir, 'assets'), { recursive: true });
  if (gaId) fs.writeFileSync(path.join(distDir, 'assets', eventAsset), eventBytes);
  fs.writeFileSync(path.join(distDir, 'assets', attributionAsset), attributionBytes);

  for (const post of posts) {
    const canonical = `${BLOG_ORIGIN}/blog/${post.slug}`;
    const translations = translationAlternates(post, translationGroups);
    const ui = UI[post.lang];
    const publisher = { '@type': 'Organization', '@id': BLOG_ORIGIN + '/#organization', name: AUTHOR, url: BLOG_ORIGIN + '/' };
    const article = {
      '@context': 'https://schema.org', '@type': 'Article',
      headline: post.title, description: post.description, datePublished: post.date,
      dateModified: post.updated, author: publisher,
      publisher, mainEntityOfPage: canonical, url: canonical, '@id': canonical + '#article',
      inLanguage: post.lang,
      ...(post.cover ? { image: new URL(post.cover, BLOG_ORIGIN).href } : {}),
    };
    const breadcrumb = {
      '@context': 'https://schema.org', '@type': 'BreadcrumbList',
      itemListElement: [
        { '@type': 'ListItem', position: 1, name: ui.blog, item: `${BLOG_ORIGIN}${listPath(post.lang)}` },
        { '@type': 'ListItem', position: 2, name: CATEGORY_LABELS[post.lang][post.category], item: `${BLOG_ORIGIN}${categoryPath(post.lang, post.category)}` },
        { '@type': 'ListItem', position: 3, name: post.title, item: canonical },
      ],
    };
    let answerBlock = '';
    if (post.travellerQuestion) {
      // The visible answer and machine-readable text always share the same source.
      const { travellerQuestion: question, travellerAnswer: answer } = post;
      article.mainEntity = {
        '@type': 'Question', '@id': canonical + '#answer', name: question,
        acceptedAnswer: { '@type': 'Answer', text: answer },
      };
      answerBlock = '<section id="answer"><h2>' + escapeHtml(question) +
        '</h2><p>' + escapeHtml(answer) + '</p></section>';
    }
    const jsonLd = [article, breadcrumb];
    if (post.category === 'faq' && Array.isArray(post.faq)) {
      jsonLd.push({
        '@context': 'https://schema.org', '@type': 'FAQPage', url: canonical, inLanguage: post.lang,
        mainEntity: post.faq.map(({ question, answer }) => ({
          '@type': 'Question', name: question,
          acceptedAnswer: { '@type': 'Answer', text: answer },
        })),
      });
    }
    const cover = post.cover
      ? `<img class="cover" src="${escapeHtml(post.cover)}" alt="" loading="lazy" decoding="async" width="${Number(post.coverWidth)}" height="${Number(post.coverHeight)}">`
      : '';
    const bookingHref = post.bookingService ? `/booking?service=${post.bookingService}&lang=${bookingLanguage(post.lang)}` : `/booking?lang=${bookingLanguage(post.lang)}`;
    const golf = post.category === 'golf';
    const golfLine = golf && ['ja','zh-TW','th'].includes(post.lang);
    const supportUrl = golfLine ? 'https://lin.ee/55A9phq'
      : golf && post.lang === 'ko' ? 'https://open.kakao.com/o/s1NCCSWi' : ui.supportUrl;
    const supportLabel = golf ? {
      ko:'모아모아 카카오톡 상담', en:'Ask MoaMoa on WhatsApp', ja:'LINEでMoaMoaに相談',
      zh:'通过 WhatsApp 咨询 MoaMoa', 'zh-TW':'透過 LINE 諮詢 MoaMoa',
      th:'ปรึกษา MoaMoa ทาง LINE', ru:'Связаться с MoaMoa в WhatsApp',
    }[post.lang] : ui.support;
    // This Korean join guide leads with golf planning; the vehicle form stays available below.
    const isGolfConsultGuide = post.lang === 'ko' && post.slug === 'pattaya-solo-golf-join';
    const primaryCta = isGolfConsultGuide ? { href: supportUrl, label: '골프 조인·라운드 상담' } : undefined;
    const secondaryCta = isGolfConsultGuide ? { href: bookingHref, label: '골프장 차량만 예약' } : { href: supportUrl, label: supportLabel };
    const ctaTitle = isGolfConsultGuide ? '⛳ 모아모아 · 조인·라운드와 이동을 함께 상담' : SERVICE_CTA[post.bookingService]?.[post.lang] || ui.cta;
    const body = `<main><article class="article"><nav><a href="${listPath(post.lang)}">${ui.blog}</a> / <a href="${categoryPath(post.lang, post.category)}">${CATEGORY_LABELS[post.lang][post.category]}</a></nav>${languageSwitcher(translations, post.lang)}<h1>${escapeHtml(post.title)}</h1><p class="updated">${ui.updated}: <time datetime="${post.updated}">${post.updated}</time></p>${golfWidget(post,posts)}${cover}<div class="content">${answerBlock}${localizeBookingLinks(marked.parse(post.content), post.lang)}</div>${relatedBlock(post, posts)}<aside class="cta"><strong>${escapeHtml(ctaTitle)}</strong><div><a class="cta-primary" href="${escapeHtml(primaryCta?.href || bookingHref)}">${escapeHtml(primaryCta?.label || ui.book)}</a><a class="cta-secondary" href="${escapeHtml(secondaryCta.href)}" rel="noopener noreferrer">${escapeHtml(secondaryCta.label)}</a></div></aside></article></main>`;
    write(path.join(post.slug, 'index.html'), page({
      title: `${post.title} | TRider`, description: post.description,
      canonical, lang: post.lang, body, image: post.cover, jsonLd, bookingHref, primaryCta,
      alternates: alternateLinks(translations),
    }));
  }

  for (const lang of LANGUAGES.filter((item) => posts.some((post) => post.lang === item))) {
    const ui = UI[lang];
    const languagePosts = posts.filter((post) => post.lang === lang);
    // Lead new-market indexes with arrival/return and booking intent, then golf planning.
    if (['zh', 'ja', 'ru'].includes(lang)) {
      const topics = ['suvarnabhumi-to-pattaya', 'don-mueang-to-pattaya', 'pattaya-to-airport-transfer', 'thailand-airport-taxi-booking-guide', 'trider-airport-transfer-faq', 'suvarnabhumi-airport-pickup-guide', 'suvarnabhumi-to-bangkok-city', 'thailand-airport-taxi-fare-tips'];
      const priority = post => { const index = topics.indexOf(post.translationKey); return index < 0 ? topics.length : index; };
      languagePosts.sort((a, b) => priority(a) - priority(b));
    }
    const filters = LANGUAGES.filter((item) => posts.some((post) => post.lang === item)).map((item) => `<a href="${listPath(item)}" lang="${HREFLANG[item]}">${LANGUAGE_NAMES[item]}</a>`).join('');
    const listBody = `<main><section class="hero"><p class="eyebrow">Thailand travel guide</p><h1>${ui.title}</h1><p>${ui.intro}</p><nav class="language-filters" aria-label="Languages">${filters}</nav></section><section class="post-list">${languagePosts.map(postCard).join('')}</section></main>`;
    const listRelative = lang === 'ko' ? 'index.html' : path.join('lang', lang, 'index.html');
    const listCanonical = `${BLOG_ORIGIN}${listPath(lang)}`;
    write(listRelative, page({ title: `${ui.title} | Thailand transfers`, description: ui.intro, canonical: listCanonical, lang, body: listBody }));

    for (const category of CATEGORIES) {
      const categoryPosts = languagePosts.filter((post) => post.category === category);
      const label = CATEGORY_LABELS[lang][category];
      const empty = { ko: '등록된 글이 없습니다.', en: 'No articles yet.', ja: '記事はまだありません。', zh: '暂无文章。', 'zh-TW': '尚無文章。', ru: 'Статей пока нет.', th: 'ยังไม่มีบทความ' }[lang];
      const body = `<main><section class="hero"><p class="eyebrow">${ui.categories}</p><h1>${escapeHtml(label)}</h1><p><a href="${listPath(lang)}">${ui.all}</a></p></section><section class="post-list">${categoryPosts.length ? categoryPosts.map(postCard).join('') : `<p>${empty}</p>`}</section></main>`;
      const relative = lang === 'ko' ? path.join('category', category, 'index.html') : path.join('lang', lang, 'category', category, 'index.html');
      write(relative, page({ title: `${label} | ${ui.title}`, description: `${ui.title} · ${label}`, canonical: `${BLOG_ORIGIN}${categoryPath(lang, category)}`, lang, body }));
    }
  }

  const latestUpdated = posts.reduce((latest, post) => post.updated > latest ? post.updated : latest, '');
  const sitemapEntries = [
    { url: `${BLOG_ORIGIN}/blog/`, lastmod: latestUpdated },
    ...CATEGORIES.map((category) => ({
      url: `${BLOG_ORIGIN}/blog/category/${category}/`,
      lastmod: posts
        .filter((post) => post.category === category)
        .reduce((latest, post) => post.updated > latest ? post.updated : latest, latestUpdated),
    })),
    ...LANGUAGES.filter((lang) => lang !== 'ko' && posts.some((post) => post.lang === lang)).flatMap((lang) => [
      { url: `${BLOG_ORIGIN}${listPath(lang)}`, lastmod: posts.filter((post) => post.lang === lang).reduce((latest, post) => post.updated > latest ? post.updated : latest, '') },
      ...CATEGORIES.map((category) => ({ url: `${BLOG_ORIGIN}${categoryPath(lang, category)}`, lastmod: posts.filter((post) => post.lang === lang && post.category === category).reduce((latest, post) => post.updated > latest ? post.updated : latest, latestUpdated) })),
    ]),
    ...posts.map((post) => ({ url: `${BLOG_ORIGIN}/blog/${post.slug}`, lastmod: post.updated, alternates: translationAlternates(post, translationGroups) })),
  ];
  write('sitemap-blog.xml', `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:xhtml="http://www.w3.org/1999/xhtml">\n${sitemapEntries.map(({ url, lastmod, alternates = [] }) => `  <url><loc>${url}</loc><lastmod>${lastmod}</lastmod>${alternates.length > 1 ? alternates.map((item) => `<xhtml:link rel="alternate" hreflang="${HREFLANG[item.lang]}" href="${postUrl(item)}"/>`).join('') + (alternates.some((item) => item.lang === 'ko') ? `<xhtml:link rel="alternate" hreflang="x-default" href="${postUrl(alternates.find((item) => item.lang === 'ko'))}"/>` : '') : ''}</url>`).join('\n')}\n</urlset>\n`);
  console.log(`Built ${posts.length} blog post(s) in ${distDir}`);
}

build();
