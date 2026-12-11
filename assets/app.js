(() => {
  'use strict';

  const PAGE = 24;
  const FAV_KEY = 'maohai:favorites:v1';
  const CITY_KEY = 'maohai:city';
  const DEFAULT_CITY = 'tainan';
  // 農業部開放資料 API（允許跨網域讀取）；必須與 scripts/update_data.py 的 SOURCE_URL 相同
  const LIVE_API = 'https://data.moa.gov.tw/Service/OpenData/TransService.aspx?UnitId=QcbUEzN6E6DL&IsTransData=1';
  const LIVE_WAIT = 2000;     // 即時資料這麼久還沒到，就先顯示備份資料
  const LIVE_TIMEOUT = 20000; // 超過這個時間就放棄即時資料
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
    visitPlan: $('visitPlan'), visitGroups: $('visitGroups'), visitCount: $('visitCount'),
    visitCopy: $('visitCopy'), visitCopyFallback: $('visitCopyFallback'), visitText: $('visitText'),
    statTotal: $('statTotal'), statShelters: $('statShelters'), statDate: $('statDate'), footerDate: $('footerDate'),
    source: $('sourceNote'), dialog: $('detail'), toast: $('toast'),
  };

  const state = {
    meta: null,
    slug: DEFAULT_CITY,
    cache: new Map(),   // slug -> 已整理的名單
    source: new Map(),  // slug -> { live, at, failed }：名單來自即時資料或備份
    counts: new Map(),  // slug -> 即時資料的隻數
    pending: new Map(), // slug -> 載入中的 Promise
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

  /* ---------- live data: same rules as build() in scripts/update_data.py ---------- */
  function clean(value) {
    return String(value ?? '').replace(/\s+/g, ' ').trim();
  }

  function parseDate(value) {
    const m = /^(\d{4})[-/](\d{1,2})[-/](\d{1,2})/.exec(clean(value));
    if (!m) return null;
    const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
    if (y < 2000) return null;
    const day = new Date(Date.UTC(y, mo - 1, d));
    if (day.getUTCMonth() !== mo - 1 || day.getUTCDate() !== d) return null;
    return `${y}-${String(mo).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
  }

  function photoUrl(value) {
    const url = clean(value);
    const lower = url.toLowerCase();
    if (lower.startsWith('https://')) return url;
    if (lower.startsWith('http://')) return `https://${url.slice(7)}`;
    return '';
  }

  function countyOfRecord(record, names) {
    const address = clean(record.shelter_address).replace(/台/g, '臺').replace(/ /g, '');
    for (const name of names) if (address.startsWith(name)) return name;
    for (const field of ['shelter_name', 'animal_place']) {
      const text = clean(record[field]).replace(/台/g, '臺');
      for (const name of names) if (text.startsWith(name)) return name;
    }
    for (const name of names) if (address.includes(name)) return name;
    return null;
  }

  function buildLive(records, county) {
    const names = state.meta.counties.map((c) => c.name);
    const shelters = [];
    const index = new Map();
    const animals = [];
    const seen = new Set();
    records.forEach((r) => {
      if (!r || typeof r !== 'object') return;
      if (clean(r.animal_status).toUpperCase() !== 'OPEN') return;
      const id = clean(r.animal_id);
      if (!id || seen.has(id) || countyOfRecord(r, names) !== county.name) return;
      seen.add(id);
      const shelterName = clean(r.shelter_name);
      if (!index.has(shelterName)) {
        index.set(shelterName, shelters.length);
        shelters.push({ name: shelterName, addr: clean(r.shelter_address), tel: clean(r.shelter_tel) });
      }
      const animal = {
        id,
        no: clean(r.animal_subid),
        kind: clean(r.animal_kind),
        breed: clean(r.animal_Variety),
        sex: clean(r.animal_sex).toUpperCase(),
        age: clean(r.animal_age).toUpperCase(),
        body: clean(r.animal_bodytype).toUpperCase(),
        color: clean(r.animal_colour),
        fixed: clean(r.animal_sterilization).toUpperCase(),
        open: parseDate(r.animal_opendate),
        s: index.get(shelterName),
        photo: photoUrl(r.album_file),
      };
      const note = [clean(r.animal_remark), clean(r.animal_caption)].filter(Boolean).join('\n');
      if (note) animal.note = note;
      const place = clean(r.animal_place);
      if (place && place !== shelterName) animal.place = place;
      animals.push(animal);
    });
    return { county: county.name, slug: county.slug, shelters, animals };
  }

  async function loadLive(county) {
    if (!Number.isInteger(county.area)) throw new Error('no area id');
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), LIVE_TIMEOUT);
    try {
      const response = await fetch(`${LIVE_API}&animal_area_pkid=${county.area}`, {
        cache: 'no-store', credentials: 'omit', referrerPolicy: 'no-referrer', signal: controller.signal,
      });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      const records = await response.json();
      if (!Array.isArray(records)) throw new Error('unexpected JSON');
      const payload = buildLive(records, county);
      if (!payload.animals.length && county.count > 0) throw new Error('no animals');
      return prepare(payload);
    } finally {
      clearTimeout(timer);
    }
  }

  async function loadBackup(slug) {
    const response = await fetch(`data/city/${slug}.json`, { cache: 'no-cache' });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    return prepare(await response.json());
  }

  function store(slug, list, info) {
    state.cache.set(slug, list);
    state.source.set(slug, info);
    if (info.live) {
      state.counts.set(slug, list.length);
      updateCounts();
    }
  }

  const sleep = (ms) => new Promise((resolve) => { setTimeout(resolve, ms); });

  // 先等即時資料 LIVE_WAIT 毫秒；沒到就先用備份，即時資料之後到了再換上
  async function fetchCounty(slug) {
    const county = state.meta.counties.find((c) => c.slug === slug);
    const live = loadLive(county);
    const backup = loadBackup(slug);
    backup.catch(() => {});
    const first = await Promise.race([
      live.then((list) => ({ list }), () => ({ failed: true })),
      sleep(LIVE_WAIT).then(() => ({ late: true })),
    ]);
    if (first.list) {
      store(slug, first.list, { live: true, at: new Date() });
      return first.list;
    }
    let list;
    try {
      list = await backup;
    } catch (error) {
      if (first.failed) throw error;
      const fresh = await live;
      store(slug, fresh, { live: true, at: new Date() });
      return fresh;
    }
    store(slug, list, { live: false, failed: Boolean(first.failed) });
    if (first.late) {
      live.then((fresh) => {
        store(slug, fresh, { live: true, at: new Date() });
        lateArrival(slug);
      }, () => {
        state.source.set(slug, { live: false, failed: true });
        if (slug === state.slug) showSource();
      });
    }
    return list;
  }

  function loadCounty(slug) {
    if (state.cache.has(slug)) return Promise.resolve(state.cache.get(slug));
    if (!state.pending.has(slug)) {
      state.pending.set(slug, fetchCounty(slug).finally(() => state.pending.delete(slug)));
    }
    return state.pending.get(slug);
  }

  function lateArrival(slug) {
    if (state.favView) {
      refresh(true);
    } else if (slug === state.slug) {
      refresh(true);
      toast('已換成農業部的最新名單');
    }
  }

  const timeFormat = new Intl.DateTimeFormat('zh-TW', {
    timeZone: 'Asia/Taipei', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
  });
  function when(date) {
    const parts = (d) => {
      const p = {};
      timeFormat.formatToParts(d).forEach((x) => { p[x.type] = x.value; });
      return p;
    };
    const p = parts(date);
    const t = parts(new Date());
    const day = p.month === t.month && p.day === t.day ? '今天' : `${Number(p.month)}/${Number(p.day)}`;
    return `${day} ${p.hour}:${p.minute}`;
  }
  function backupLabel() {
    const t = Date.parse(state.meta.updated);
    return Number.isFinite(t) ? when(new Date(t)) : state.meta.data_date;
  }

  function updateCounts() {
    const count = (c) => (state.counts.has(c.slug) ? state.counts.get(c.slug) : c.count);
    el.statTotal.textContent = `${fmt(state.meta.counties.reduce((sum, c) => sum + count(c), 0))} 隻`;
    Array.from(el.city.options).forEach((option) => {
      const c = state.meta.counties.find((x) => x.slug === option.value);
      if (c) option.textContent = `${c.name}（${fmt(count(c))} 隻）`;
    });
  }

  function showSource() {
    const info = state.source.get(state.slug);
    if (!info || state.favView) {
      el.source.hidden = true;
      return;
    }
    el.source.hidden = false;
    if (info.live) {
      el.source.className = 'source-note';
      el.source.textContent = `資料來源：農業部開放資料，${when(info.at)} 即時取得。`;
      el.statDate.textContent = when(info.at);
      return;
    }
    el.statDate.textContent = backupLabel();
    el.source.className = info.failed ? 'source-note backup' : 'source-note loading';
    el.source.textContent = info.failed
      ? `暫時連不上農業部，先顯示 ${backupLabel()} 的備份資料。`
      : `正在向農業部取得最新名單，先顯示 ${backupLabel()} 的備份資料。`;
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
        no: a.no || '', shelterAddr: a.shelter.addr, shelterTel: a.shelter.tel, place: a.place || '',
        photo: a.photo || '', open: a.open || null, saved: new Date().toISOString().slice(0, 10),
      };
      toast(storageOk ? '已加入收藏，重新整理頁面也會保留' : '已收藏（這次瀏覽有效）');
    }
    writeStore(FAV_KEY, favorites);
    updateFavUI();
    if (state.favView) refresh(true);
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
    const slugs = [...new Set(Object.values(favorites).map((s) => s.slug).filter(Boolean))];
    await Promise.all(slugs.map((slug) => loadCounty(slug).catch(() => [])));
    return Object.values(favorites).map((s) => {
      const list = state.cache.get(s.slug) || [];
      const live = list.find((a) => String(a.id) === String(s.id));
      if (live) return live;
      return {
        id: s.id, slug: s.slug, title: s.title, metaText: s.meta, photo: s.photo, open: s.open, gone: true,
        no: s.no, place: s.place, shelter: { name: s.shelter, addr: s.shelterAddr || '', tel: s.shelterTel || '' },
        wait: waitInfo(s.open), search: '',
      };
    });
  }

  /* ---------- visit list ---------- */
  function renderVisitList(animals) {
    el.visitPlan.hidden = animals.length === 0;
    if (!animals.length) el.visitPlan.open = false;
    el.visitCopyFallback.hidden = true;

    const byCounty = new Map();
    animals.forEach((a) => {
      const county = a.county || countyName(a.slug) || '縣市未提供';
      const shelters = byCounty.get(county) || new Map();
      byCounty.set(county, shelters);
      const key = norm(a.shelter.name || a.shelter.addr) || String(a.id);
      const group = shelters.get(key) || { name: a.shelter.name || '收容所未提供', addr: '', tel: '', animals: [] };
      group.addr ||= a.shelter.addr;
      group.tel ||= a.shelter.tel;
      group.animals.push(a);
      shelters.set(key, group);
    });

    const output = document.createDocumentFragment();
    const message = ['🐾 全臺探訪清單'];
    for (const [county, shelters] of [...byCounty].sort(([a], [b]) => a.localeCompare(b, 'zh-TW'))) {
      const section = document.createElement('section');
      const heading = document.createElement('h3');
      heading.textContent = county;
      section.appendChild(heading);
      message.push('', `【${county}】`);

      for (const group of shelters.values()) {
        const stop = document.createElement('div');
        stop.className = 'visit-stop';
        const name = document.createElement('h4');
        name.textContent = group.name;
        stop.appendChild(name);
        message.push(group.name);
        if (group.addr) message.push(`地址：${group.addr}`);
        if (group.tel) message.push(`電話：${group.tel}`);

        const contacts = document.createElement('div');
        contacts.className = 'visit-contacts';
        if (group.addr) {
          const address = document.createElement('span');
          address.textContent = group.addr;
          contacts.appendChild(address);
        }
        const digits = group.tel.replace(/[^\d+]/g, '');
        if (digits) {
          const call = document.createElement('a');
          call.href = `tel:${digits}`;
          call.textContent = group.tel;
          contacts.appendChild(call);
        }
        if (group.addr) {
          const map = document.createElement('a');
          map.href = mapUrl(group.name, group.addr);
          map.target = '_blank';
          map.rel = 'noopener';
          map.textContent = 'Google 地圖';
          contacts.appendChild(map);
        }
        if (contacts.hasChildNodes()) stop.appendChild(contacts);

        const list = document.createElement('ul');
        group.animals.forEach((a) => {
          const row = document.createElement('li');
          const code = a.no ? `編號 ${a.no}` : '編號未提供';
          const place = a.place ? ` · ${a.place}` : '';
          const status = a.gone ? '（目前名單未找到，請先確認）' : '';
          row.textContent = `${a.title} · ${code}${place}${status}`;
          if (a.gone) row.className = 'visit-unconfirmed';
          list.appendChild(row);
          message.push(`• ${row.textContent}`);
        });
        stop.appendChild(list);
        section.appendChild(stop);
      }
      output.appendChild(section);
    }
    message.push('', '出發前請先致電收容所，確認毛孩狀態與探訪時間。');
    el.visitText.value = message.join('\n');
    el.visitCount.textContent = `${fmt(animals.length)} 隻 · ${fmt(byCounty.size)} 個縣市`;
    el.visitGroups.replaceChildren(output);
  }

  el.visitCopy.addEventListener('click', async () => {
    const copied = await copy(el.visitText.value, '已複製探訪清單，可以貼到 LINE', '');
    el.visitCopyFallback.hidden = copied;
    if (!copied) {
      el.visitText.focus();
      el.visitText.select();
    }
  });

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

  async function refresh(keepShown) {
    const f = filters();
    if (keepShown !== true) state.shown = PAGE;
    el.favBanner.hidden = !state.favView;
    el.favToggle.setAttribute('aria-pressed', String(state.favView));
    let base;
    if (state.favView) {
      base = await favoriteList();
      if (!state.favView) return;
      el.title.textContent = '我的收藏';
      sortList(base, f.sort);
      state.list = base;
      renderVisitList(base);
      el.count.textContent = `共 ${fmt(base.length)} 隻`;
      el.emptyTitle.textContent = '還沒有收藏的毛孩';
      el.emptyText.textContent = '在卡片右上角按愛心，就會收藏在這裡。';
      el.reset.hidden = true;
    } else {
      el.visitPlan.hidden = true;
      el.visitPlan.open = false;
      if (!state.cache.has(state.slug)) return; // 名單還在載入，載入完成後 selectCounty() 會再呼叫
      base = state.cache.get(state.slug);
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
    showSource();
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
    if (!state.cache.has(slug)) {
      skeleton(8);
      el.title.textContent = `${countyName(slug)}的毛孩`;
      el.count.textContent = '正在取得最新名單…';
      el.empty.hidden = true;
      el.more.hidden = true;
      el.source.hidden = true;
    }
    try {
      await loadCounty(slug);
    } catch (error) {
      if (state.slug !== slug) return;
      el.source.hidden = true;
      el.grid.replaceChildren();
      el.count.textContent = '';
      el.title.textContent = '資料載入失敗';
      el.empty.hidden = false;
      el.emptyTitle.textContent = '資料載入失敗';
      el.emptyText.textContent = '請檢查網路後重新整理頁面。';
      return;
    }
    if (state.slug !== slug) return; // 等待期間使用者已換到別的縣市
    await refresh();
  }

  /* ---------- detail dialog ---------- */
  function setText(id, text) { $(id).textContent = text || '—'; }

  function mapUrl(name, address) {
    return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(`${name} ${address}`.trim())}`;
  }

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
    map.hidden = !a.shelter.name && !a.shelter.addr;
    map.href = mapUrl(a.shelter.name, a.shelter.addr);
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
  async function copy(text, message, failureMessage = `請手動複製：${text}`) {
    try {
      await navigator.clipboard.writeText(text);
      toast(message);
      return true;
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
      if (ok || failureMessage) toast(ok ? message : failureMessage);
      return ok;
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
    el.favBanner.hidden = true;
    el.visitPlan.hidden = true;
    el.visitPlan.open = false;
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
    const shared = /#a=([^&]+)/.exec(location.hash); // 先讀起來：載入名單時 syncURL() 會改寫網址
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
    el.statDate.textContent = backupLabel();
    el.footerDate.textContent = ` 名單在開啟網頁時向農業部即時取得；備份資料更新於 ${backupLabel()}。`;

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

    if (shared) {
      let id = shared[1];
      try { id = decodeURIComponent(id); } catch (error) { /* 保留原字串 */ }
      const list = state.cache.get(state.slug) || [];
      const found = list.find((a) => String(a.id) === id);
      if (found) openDetail(found);
      else toast('找不到這隻毛孩，可能已被認養或資料已更新');
    }
  }

  start();
})();
