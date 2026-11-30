(() => {
  'use strict';

  const PAGE = 24;
  const FAV_KEY = 'maohai:favorites:v1';
  const CITY_KEY = 'maohai:city';
  const DEFAULT_CITY = 'tainan';
  const LABEL = {
    sex: { M: '公', F: '母', N: '性別未填' },
    age: { CHILD: '幼年', ADULT: '成年' },
    body: { SMALL: '小型', MEDIUM: '中型', BIG: '大型' },
    fixed: { T: '已絕育', F: '未絕育', N: '未填寫' },
  };
  const ICON = {
    heart: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 20.5s-7.6-4.6-9.5-9.4C1 7.4 3.4 4 7 4c2.1 0 3.8 1.1 5 2.8C13.2 5.1 14.9 4 17 4c3.6 0 6 3.4 4.5 7.1-1.9 4.8-9.5 9.4-9.5 9.4z"/></svg>',
    pin: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 21s-6.5-6.1-6.5-11A6.5 6.5 0 0 1 12 3.5 6.5 6.5 0 0 1 18.5 10c0 4.9-6.5 11-6.5 11z"/><circle cx="12" cy="10" r="2.3"/></svg>',
    paw: '<svg viewBox="0 0 64 64" aria-hidden="true"><ellipse cx="19" cy="27" rx="5" ry="6.5" transform="rotate(-18 19 27)"/><ellipse cx="27.5" cy="18.5" rx="5" ry="6.8"/><ellipse cx="36.5" cy="18.5" rx="5" ry="6.8"/><ellipse cx="45" cy="27" rx="5" ry="6.5" transform="rotate(18 45 27)"/><path d="M32 30c-7 0-14 8.5-14 14.5 0 4 3 6 6.5 6 3 0 4.8-1.6 7.5-1.6s4.5 1.6 7.5 1.6c3.5 0 6.5-2 6.5-6C46 38.5 39 30 32 30z"/></svg>',
  };

  const $ = (id) => document.getElementById(id);
  const el = {
    form: $('filterForm'), city: $('city'), sex: $('sex'), age: $('age'), body: $('body'), sort: $('sort'), q: $('q'),
    photoOnly: $('photoOnly'),
    grid: $('grid'), empty: $('empty'), emptyTitle: $('emptyTitle'), emptyText: $('emptyText'), reset: $('resetBtn'),
    more: $('moreBtn'), title: $('resultTitle'), count: $('resultCount'), results: $('results'),
    favToggle: $('favToggle'), favCount: $('favCount'), favBanner: $('favBanner'), favBack: $('favBack'),
    statTotal: $('statTotal'), statShelters: $('statShelters'), statDate: $('statDate'), footerDate: $('footerDate'),
    dialog: $('detail'), toast: $('toast'),
  };

  const state = {
    meta: null,
    slug: DEFAULT_CITY,
    cache: new Map(),
    favView: false,
    shown: PAGE,
    list: [],
    current: null,
  };

  const now = new Date();
  const TODAY = Date.UTC(now.getFullYear(), now.getMonth(), now.getDate());
  const fmt = (n) => Number(n).toLocaleString('zh-TW');

  /* ---------- storage (fails safely when the browser blocks it) ---------- */
  let storageOk = true;
  function readStore(key, fallback) {
    try {
      const raw = window.localStorage.getItem(key);
      return raw ? JSON.parse(raw) : fallback;
    } catch (error) {
      storageOk = false;
      return fallback;
    }
  }
  function writeStore(key, value) {
    try {
      window.localStorage.setItem(key, JSON.stringify(value));
      return true;
    } catch (error) {
      if (storageOk) toast('這個瀏覽器無法儲存資料，收藏只在這次瀏覽有效。');
      storageOk = false;
      return false;
    }
  }
  let favorites = readStore(FAV_KEY, {});
  if (!favorites || typeof favorites !== 'object' || Array.isArray(favorites)) favorites = {};

  /* ---------- helpers ---------- */
  function norm(text) {
    return String(text || '').replace(/台/g, '臺').toLowerCase();
  }

  function waitInfo(open) {
    if (!open) return { days: null, rank: 2, label: '開放日期未提供', cls: 'unknown' };
    const [y, m, d] = open.split('-').map(Number);
    const diff = Math.round((TODAY - Date.UTC(y, m - 1, d)) / 86400000);
    if (diff < 0) return { days: null, rank: 1, label: `${m}/${d} 開放認養`, cls: 'future' };
    if (diff === 0) return { days: 0, rank: 0, label: '今天開放認養', cls: '' };
    return { days: diff, rank: 0, label: `已等待 ${fmt(diff)} 天`, cls: diff >= 365 ? 'long' : '' };
  }

  function titleOf(a) {
    const breed = a.breed && !/^混種/.test(a.breed) ? a.breed : '';
    const color = a.color || '';
    if (breed) return `${color ? color + ' ' : ''}${breed}`;
    const kind = a.kind === '狗' ? '狗狗' : a.kind === '貓' ? '貓咪' : (a.kind || '毛孩');
    return `${color}${kind}`;
  }

  function metaOf(a) {
    return [a.kind, LABEL.sex[a.sex], LABEL.age[a.age], LABEL.body[a.body]].filter(Boolean).join(' · ');
  }

  function prepare(payload) {
    return payload.animals.map((a) => {
      const shelter = payload.shelters[a.s] || { name: '', addr: '', tel: '' };
      const item = Object.assign({}, a, { slug: payload.slug, county: payload.county, shelter });
      item.wait = waitInfo(a.open);
      item.title = titleOf(item);
      item.search = norm([a.color, a.breed, a.kind, shelter.name, a.place, a.no].join(' '));
      return item;
    });
  }

  async function loadCounty(slug) {
    if (state.cache.has(slug)) return state.cache.get(slug);
    const response = await fetch(`data/city/${slug}.json`, { cache: 'no-cache' });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const list = prepare(await response.json());
    state.cache.set(slug, list);
    return list;
  }

  function countyName(slug) {
    const county = state.meta && state.meta.counties.find((c) => c.slug === slug);
    return county ? county.name : '';
  }

  /* ---------- filters and URL ---------- */
  function filters() {
    const kind = el.form.querySelector('input[name="kind"]:checked');
    return {
      kind: kind ? kind.value : '',
      sex: el.sex.value, age: el.age.value, body: el.body.value,
      sort: el.sort.value, q: el.q.value.trim(), photoOnly: el.photoOnly.checked,
    };
  }

  function applyFiltersFromURL() {
    const params = new URLSearchParams(location.search);
    const set = (select, value, allowed) => { if (value && allowed.includes(value)) select.value = value; };
    set(el.sex, params.get('sex'), ['M', 'F']);
    set(el.age, params.get('age'), ['CHILD', 'ADULT']);
    set(el.body, params.get('body'), ['SMALL', 'MEDIUM', 'BIG']);
    set(el.sort, params.get('sort'), ['wait', 'new']);
    const kind = params.get('kind');
    if (kind === '狗' || kind === '貓') el.form.querySelector(`input[name="kind"][value="${kind}"]`).checked = true;
    if (params.get('q')) el.q.value = params.get('q').slice(0, 40);
    if (params.get('photo') === '1') el.photoOnly.checked = true;
    if (params.get('fav') === '1') state.favView = true;
    return params.get('city');
  }

  function syncURL() {
    const f = filters();
    const params = new URLSearchParams();
    params.set('city', state.slug);
    if (f.kind) params.set('kind', f.kind);
    if (f.sex) params.set('sex', f.sex);
    if (f.age) params.set('age', f.age);
    if (f.body) params.set('body', f.body);
    if (f.sort !== 'new') params.set('sort', f.sort);
    if (f.q) params.set('q', f.q);
    if (f.photoOnly) params.set('photo', '1');
    if (state.favView) params.set('fav', '1');
    const hash = state.current ? `#a=${encodeURIComponent(state.current.id)}` : '';
    history.replaceState(null, '', `${location.pathname}?${params.toString()}${hash}`);
  }

  function matches(a, f) {
    if (f.kind && a.kind !== f.kind) return false;
    if (f.sex && a.sex !== f.sex) return false;
    if (f.age && a.age !== f.age) return false;
    if (f.body && a.body !== f.body) return false;
    if (f.photoOnly && !a.photo) return false;
    if (f.q) {
      const terms = norm(f.q).split(/\s+/).filter(Boolean);
      if (!terms.every((t) => a.search.includes(t))) return false;
    }
    return true;
  }

  function sortList(list, mode) {
    const byId = (a, b) => String(a.id).localeCompare(String(b.id));
    if (mode === 'new') {
      return list.sort((a, b) => (b.open || '').localeCompare(a.open || '') || byId(a, b));
    }
    return list.sort((a, b) => (a.wait.rank - b.wait.rank)
      || ((b.wait.days ?? -1) - (a.wait.days ?? -1))
      || (a.open || '').localeCompare(b.open || '')
      || byId(a, b));
  }

  /* ---------- favorites ---------- */
  function isFav(id) { return Object.prototype.hasOwnProperty.call(favorites, String(id)); }

  function toggleFav(a) {
    const id = String(a.id);
    if (isFav(id)) {
      delete favorites[id];
      toast('已取消收藏');
    } else {
      favorites[id] = {
        id, slug: a.slug, title: a.title, meta: metaOf(a), shelter: a.shelter.name,
        photo: a.photo || '', open: a.open || null, saved: new Date().toISOString().slice(0, 10),
      };
      toast(storageOk ? '已加入收藏，重新整理頁面也會保留' : '已收藏（這次瀏覽有效）');
    }
    writeStore(FAV_KEY, favorites);
    updateFavUI();
  }

  function updateFavUI() {
    const n = Object.keys(favorites).length;
    el.favCount.textContent = String(n);
    el.favToggle.setAttribute('aria-pressed', String(state.favView));
    document.querySelectorAll('.fav-btn').forEach((btn) => {
      const on = isFav(btn.dataset.id);
      btn.setAttribute('aria-pressed', String(on));
      btn.setAttribute('aria-label', on ? '取消收藏' : '加入收藏');
    });
    if (state.current) {
      const on = isFav(state.current.id);
      $('dFav').setAttribute('aria-pressed', String(on));
      $('dFav').textContent = on ? '已收藏' : '收藏';
    }
  }

  async function favoriteList() {
    const saved = Object.values(favorites);
    const slugs = [...new Set(saved.map((s) => s.slug).filter(Boolean))];
    await Promise.all(slugs.map((slug) => loadCounty(slug).catch(() => [])));
    return saved.map((s) => {
      const list = state.cache.get(s.slug) || [];
      const live = list.find((a) => String(a.id) === String(s.id));
      if (live) return live;
      return {
        id: s.id, slug: s.slug, title: s.title, metaText: s.meta, photo: s.photo, open: s.open, gone: true,
        shelter: { name: s.shelter, addr: '', tel: '' }, wait: waitInfo(s.open), search: '',
      };
    });
  }

  /* ---------- rendering ---------- */
  function photoNode(a, className) {
    const box = document.createElement('div');
    box.className = className;
    const fallback = () => {
      box.querySelectorAll('img').forEach((node) => node.remove());
      box.insertAdjacentHTML('afterbegin', `<div class="no-photo-art">${ICON.paw}<span>收容所尚未提供照片</span></div>`);
    };
    if (!a.photo) {
      fallback();
      return box;
    }
    const img = document.createElement('img');
    img.src = a.photo;
    img.alt = `${a.title}的照片`;
    img.loading = 'lazy';
    img.decoding = 'async';
    img.referrerPolicy = 'no-referrer';
    img.addEventListener('error', fallback, { once: true });
    box.appendChild(img);
    return box;
  }

  function card(a) {
    const article = document.createElement('article');
    article.className = 'card';

    const open = document.createElement('button');
    open.type = 'button';
    open.className = 'card-open';
    open.setAttribute('aria-label', `${a.title}，${a.wait.label}，查看詳細資料`);
    const photo = photoNode(a, 'card-photo');
    const badge = document.createElement('span');
    badge.className = `wait-badge ${a.wait.cls}`;
    badge.textContent = a.wait.label;
    photo.appendChild(badge);
    open.appendChild(photo);

    const body = document.createElement('div');
    body.className = 'card-body';
    const title = document.createElement('p');
    title.className = 'card-title';
    title.textContent = a.title;
    const meta = document.createElement('p');
    meta.className = 'card-meta';
    meta.textContent = a.metaText || metaOf(a);
    const shelter = document.createElement('p');
    shelter.className = 'card-shelter';
    shelter.innerHTML = ICON.pin;
    shelter.appendChild(document.createTextNode(a.place ? `${a.shelter.name}（${a.place}）` : a.shelter.name));
    const date = document.createElement('p');
    date.className = 'card-date';
    date.textContent = a.open ? `開放認養 ${a.open}` : '開放認養日期未提供';
    body.append(title, meta, shelter, date);
    if (a.gone) {
      const gone = document.createElement('p');
      gone.className = 'card-gone';
      gone.textContent = '資料中已找不到，可能已被認養或下架';
      body.appendChild(gone);
      open.disabled = true;
    }
    open.appendChild(body);
    open.addEventListener('click', () => openDetail(a));

    const fav = document.createElement('button');
    fav.type = 'button';
    fav.className = 'fav-btn';
    fav.dataset.id = String(a.id);
    fav.innerHTML = ICON.heart;
    fav.setAttribute('aria-pressed', String(isFav(a.id)));
    fav.setAttribute('aria-label', isFav(a.id) ? '取消收藏' : '加入收藏');
    fav.addEventListener('click', () => toggleFav(a));

    article.append(open, fav);
    return article;
  }

  function renderPage() {
    const visible = state.list.slice(0, state.shown);
    const fragment = document.createDocumentFragment();
    visible.forEach((a) => fragment.appendChild(card(a)));
    el.grid.replaceChildren(fragment);
    el.grid.setAttribute('aria-busy', 'false');
    const rest = state.list.length - visible.length;
    el.more.hidden = rest <= 0;
    el.more.textContent = `顯示更多（還有 ${fmt(rest)} 隻）`;
  }

  async function refresh() {
    const f = filters();
    state.shown = PAGE;
    el.favBanner.hidden = !state.favView;
    el.favToggle.setAttribute('aria-pressed', String(state.favView));
    let base;
    if (state.favView) {
      base = await favoriteList();
      el.title.textContent = '我的收藏';
      sortList(base, f.sort);
      state.list = base;
      el.count.textContent = `共 ${fmt(base.length)} 隻`;
      el.emptyTitle.textContent = '還沒有收藏的毛孩';
      el.emptyText.textContent = '在卡片右上角按愛心，就會收藏在這裡。';
      el.reset.hidden = true;
    } else {
      base = state.cache.get(state.slug) || [];
      const list = sortList(base.filter((a) => matches(a, f)), f.sort);
      state.list = list;
      el.title.textContent = `${countyName(state.slug)}的毛孩`;
      el.count.textContent = `符合條件 ${fmt(list.length)} 隻（共 ${fmt(base.length)} 隻）`;
      el.emptyTitle.textContent = '沒有符合條件的毛孩';
      el.emptyText.textContent = '換個條件試試看，或清除所有篩選。';
      el.reset.hidden = false;
    }
    el.empty.hidden = state.list.length > 0;
    renderPage();
    syncURL();
  }

  function skeleton(count) {
    const fragment = document.createDocumentFragment();
    for (let i = 0; i < count; i += 1) {
      const div = document.createElement('div');
      div.className = 'card skeleton';
      div.innerHTML = '<div class="card-photo"></div><div class="card-body"><p></p><p style="width:60%"></p></div>';
      fragment.appendChild(div);
    }
    el.grid.replaceChildren(fragment);
    el.grid.setAttribute('aria-busy', 'true');
  }

  async function selectCounty(slug) {
    state.slug = slug;
    writeStore(CITY_KEY, slug);
    if (!state.cache.has(slug)) skeleton(8);
    try {
      await loadCounty(slug);
    } catch (error) {
      el.grid.replaceChildren();
      el.count.textContent = '';
      el.title.textContent = '資料載入失敗';
      el.empty.hidden = false;
      el.emptyTitle.textContent = '資料載入失敗';
      el.emptyText.textContent = '請檢查網路後重新整理頁面。';
      return;
    }
    await refresh();
  }

  /* ---------- detail dialog ---------- */
  function setText(id, text) { $(id).textContent = text || '—'; }

  function openDetail(a) {
    state.current = a;
    const img = $('dPhoto');
    const photoBox = img.parentElement;
    photoBox.querySelectorAll('.no-photo-art').forEach((n) => n.remove());
    img.hidden = false;
    const showFallback = () => {
      img.hidden = true;
      photoBox.insertAdjacentHTML('beforeend', `<div class="no-photo-art">${ICON.paw}<span>收容所尚未提供照片</span></div>`);
    };
    img.onerror = showFallback;
    img.alt = `${a.title}的照片`;
    if (a.photo) img.src = a.photo; else { img.removeAttribute('src'); showFallback(); }

    setText('dKicker', `${countyName(a.slug)} · ${metaOf(a)}`);
    setText('detailTitle', a.title);
    const wait = $('dWait');
    wait.textContent = a.wait.label;
    wait.className = `wait-pill ${a.wait.cls === 'long' ? 'long' : ''}`;
    setText('dNo', a.no);
    setText('dBreed', a.breed);
    setText('dColor', a.color);
    setText('dBody', LABEL.body[a.body]);
    setText('dFixed', LABEL.fixed[a.fixed]);
    setText('dOpen', a.open);
    setText('dShelter', a.place ? `${a.shelter.name}（${a.place}）` : a.shelter.name);
    setText('dAddr', a.shelter.addr);
    setText('dTel', a.shelter.tel);
    const note = $('dNote');
    note.hidden = !a.note;
    note.textContent = a.note || '';

    const digits = (a.shelter.tel || '').replace(/[^\d+]/g, '');
    const call = $('dCall');
    call.hidden = !digits;
    call.href = digits ? `tel:${digits}` : '#';
    const map = $('dMap');
    const query = `${a.shelter.name} ${a.shelter.addr}`.trim();
    map.hidden = !query;
    map.href = `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(query)}`;
    $('dCopyNo').hidden = !a.no;

    updateFavUI();
    syncURL();
    if (!el.dialog.open) el.dialog.showModal();
    el.dialog.querySelector('.detail-body').scrollTop = 0;
  }

  function closeDetail() {
    if (el.dialog.open) el.dialog.close();
  }

  el.dialog.addEventListener('close', () => {
    state.current = null;
    syncURL();
  });
  el.dialog.addEventListener('click', (event) => {
    if (event.target === el.dialog) closeDetail();
  });
  $('detailClose').addEventListener('click', closeDetail);
  $('dFav').addEventListener('click', () => { if (state.current) toggleFav(state.current); });
  $('dCopyNo').addEventListener('click', () => {
    if (state.current) copy(state.current.no, `已複製收容編號 ${state.current.no}`);
  });
  $('dShare').addEventListener('click', async () => {
    const a = state.current;
    if (!a) return;
    const url = `${location.origin}${location.pathname}?city=${a.slug}#a=${encodeURIComponent(a.id)}`;
    const text = `${a.title}（${a.shelter.name}，${a.wait.label}）`;
    if (navigator.share) {
      try {
        await navigator.share({ title: '毛孩找家', text, url });
        return;
      } catch (error) {
        if (error && error.name === 'AbortError') return;
      }
    }
    copy(url, '已複製分享連結');
  });

  /* ---------- clipboard and toast ---------- */
  async function copy(text, message) {
    try {
      await navigator.clipboard.writeText(text);
      toast(message);
    } catch (error) {
      const area = document.createElement('textarea');
      area.value = text;
      area.setAttribute('readonly', '');
      area.style.position = 'fixed';
      area.style.opacity = '0';
      document.body.appendChild(area);
      area.select();
      let ok = false;
      try { ok = document.execCommand('copy'); } catch (e) { ok = false; }
      area.remove();
      toast(ok ? message : `請手動複製：${text}`);
    }
  }

  let toastTimer = 0;
  function toast(message) {
    el.toast.textContent = message;
    el.toast.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.toast.classList.remove('show'), 2600);
  }

  /* ---------- events ---------- */
  let typing = 0;
  el.form.addEventListener('input', (event) => {
    if (event.target === el.city) return;
    if (event.target === el.q) {
      clearTimeout(typing);
      typing = setTimeout(refresh, 200);
      return;
    }
    refresh();
  });
  el.form.addEventListener('submit', (event) => event.preventDefault());
  el.city.addEventListener('change', () => {
    state.favView = false;
    selectCounty(el.city.value);
  });
  el.more.addEventListener('click', () => {
    state.shown += PAGE;
    renderPage();
  });
  el.reset.addEventListener('click', () => {
    el.form.querySelector('input[name="kind"][value=""]').checked = true;
    el.sex.value = '';
    el.age.value = '';
    el.body.value = '';
    el.q.value = '';
    el.sort.value = 'new';
    el.photoOnly.checked = false;
    refresh();
  });
  el.favToggle.addEventListener('click', () => {
    state.favView = !state.favView;
    refresh();
    el.results.focus({ preventScroll: true });
  });
  el.favBack.addEventListener('click', () => {
    state.favView = false;
    refresh();
  });

  /* ---------- clock (Taiwan time) ---------- */
  const clock = $('clock');
  const clockFormat = new Intl.DateTimeFormat('zh-TW', {
    timeZone: 'Asia/Taipei', year: 'numeric', month: '2-digit', day: '2-digit', weekday: 'short',
    hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23',
  });
  function tick() {
    const time = new Date();
    const part = {};
    clockFormat.formatToParts(time).forEach((p) => { part[p.type] = p.value; });
    clock.textContent = `${part.year}/${part.month}/${part.day}（${part.weekday}）${part.hour}:${part.minute}:${part.second}`;
    clock.dateTime = time.toISOString();
  }
  tick();
  setInterval(tick, 1000);

  /* ---------- start ---------- */
  async function start() {
    const urlCity = applyFiltersFromURL();
    let meta;
    try {
      const response = await fetch('data/meta.json', { cache: 'no-cache' });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      meta = await response.json();
    } catch (error) {
      el.title.textContent = '資料載入失敗';
      el.empty.hidden = false;
      el.emptyTitle.textContent = '資料載入失敗';
      el.emptyText.textContent = '請檢查網路後重新整理頁面。';
      el.reset.hidden = true;
      el.grid.replaceChildren();
      return;
    }
    state.meta = meta;
    el.statTotal.textContent = `${fmt(meta.total)} 隻`;
    el.statShelters.textContent = `${fmt(meta.shelters)} 個`;
    el.statDate.textContent = meta.data_date.replace(/-/g, '/');
    el.footerDate.textContent = ` 資料日期：${meta.data_date}。`;

    const options = meta.counties.filter((c) => c.count > 0).map((c) => {
      const option = document.createElement('option');
      option.value = c.slug;
      option.textContent = `${c.name}（${fmt(c.count)} 隻）`;
      return option;
    });
    el.city.replaceChildren(...options);
    el.city.disabled = false;
    const valid = (slug) => meta.counties.some((c) => c.slug === slug && c.count > 0);
    const saved = readStore(CITY_KEY, null);
    state.slug = [urlCity, saved, DEFAULT_CITY, options[0] && options[0].value].find((s) => s && valid(s));
    el.city.value = state.slug;
    updateFavUI();
    await selectCounty(state.slug);

    const match = /#a=([^&]+)/.exec(location.hash);
    if (match) {
      const id = decodeURIComponent(match[1]);
      const list = state.cache.get(state.slug) || [];
      const found = list.find((a) => String(a.id) === id);
      if (found) openDetail(found);
      else toast('找不到這隻毛孩，可能已被認養或資料已更新');
    }
  }

  start();
})();
