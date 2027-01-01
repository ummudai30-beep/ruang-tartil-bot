/* Panel Konten Ruang Tartil: kendali lewat GitHub API.
   Semua data dibaca dari content/queue.json dan content/settings.json.
   Aksi dikirim ke workflow "4. Aksi Web" (atau plan.yml). */
(function () {
  'use strict';

  var OWNER = location.hostname.endsWith('.github.io')
    ? location.hostname.split('.')[0]
    : 'ummudai30-beep';
  var REPO = location.hostname.endsWith('.github.io')
    ? (location.pathname.split('/').filter(Boolean)[0] || 'ruang-tartil-bot')
    : 'ruang-tartil-bot';
  var TOKEN_KEY = 'rt_github_token';

  var STYLES = [
    ['santai', 'Santai'], ['tanya', 'Tanya-Jawab'], ['checklist', 'Checklist'],
    ['kisah', 'Kisah Singkat'], ['mitos', 'Mitos vs Fakta'], ['singkat', 'Singkat Padat'],
    ['langkah', 'Langkah demi Langkah'], ['kuis', 'Kuis Mini'], ['nasihat', 'Nasihat Hangat'],
    ['sorot', 'Sorot Inti'],
  ];
  var THEMES = ['Terang', 'Navy', 'Hijau', 'Foto'];
  var MODE_LABEL = {
    single: 'Single (gambar)', carousel: 'Carousel', motion: 'Motion (video pendek)', cerita: 'Cerita (video bernarasi)',
  };
  var STATUS_LABEL = {
    review: 'Menunggu persetujuan', scheduled: 'Terjadwal', published: 'Sudah terbit',
    rejected: 'Ditolak', revisi: 'Direvisi', failed: 'Gagal terbit',
  };
  var DEFAULT_SLOTS = [420, 600, 780, 960, 1140, 1260];

  var VIEWS = {
    ringkasan: ['Ringkasan', 'Gambaran cepat antrean konten dan jadwal.'],
    arahan: ['Arahkan Konten', 'Tentukan topik dan arahan untuk konten berikutnya.'],
    render: ['Render Massal', 'Render postingan kapan saja untuk beberapa hari ke depan.'],
    review: ['Menunggu Persetujuan', 'Konten yang sedang dibuat atau siap disetujui.'],
    scheduled: ['Terjadwal', 'Konten yang sudah masuk jadwal terbit.'],
    published: ['Sudah Terbit', 'Postingan yang sudah tayang.'],
    other: ['Gagal & Dibatalkan', 'Konten yang gagal terbit atau dibatalkan.'],
    token: ['Token GitHub', 'Atur izin kontrol panel di browser ini.'],
  };

  var state = { queue: { items: [] }, settings: {}, busy: false, batchTouched: false, focusBaseline: null, focusPending: null, focusPendingAt: 0 };

  function $(id) { return document.getElementById(id); }
  function getToken() { return localStorage.getItem(TOKEN_KEY) || ''; }
  function setToken(v) { if (v) localStorage.setItem(TOKEN_KEY, v); else localStorage.removeItem(TOKEN_KEY); }

  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }

  function fmtWib(value) {
    var d = new Date(value);
    if (isNaN(d.getTime())) return '-';
    return new Intl.DateTimeFormat('id-ID', {
      timeZone: 'Asia/Jakarta', weekday: 'short', day: 'numeric', month: 'short',
      hour: '2-digit', minute: '2-digit', hour12: false,
    }).format(d) + ' WIB';
  }

  function styleLabel(id) {
    var found = STYLES.filter(function (s) { return s[0] === id; })[0];
    return found ? found[1] : '';
  }
  function carouselTheme(styleId) {
    var idx = -1;
    for (var i = 0; i < STYLES.length; i++) if (STYLES[i][0] === styleId) idx = i;
    return idx < 0 ? '' : THEMES[idx % THEMES.length];
  }

  function toast(msg, isErr) {
    var el = $('toast');
    el.textContent = msg;
    el.className = 'toast' + (isErr ? ' err' : '');
    el.hidden = false;
    clearTimeout(toast._t);
    toast._t = setTimeout(function () { el.hidden = true; }, isErr ? 6000 : 3500);
  }

  async function api(path, opts) {
    opts = opts || {};
    var token = getToken();
    var headers = { Accept: 'application/vnd.github+json' };
    if (token) headers.Authorization = 'Bearer ' + token;
    if (opts.body) headers['Content-Type'] = 'application/json';
    var res = await fetch('https://api.github.com' + path, {
      method: opts.method || 'GET', headers: headers, body: opts.body,
    });
    if (!res.ok) {
      var data = await res.json().catch(function () { return {}; });
      throw new Error(data.message || ('GitHub API ' + res.status));
    }
    return res.json();
  }

  function decodeBase64(b64) {
    var bin = atob(String(b64 || '').replace(/\s+/g, ''));
    var bytes = new Uint8Array(bin.length);
    for (var i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return new TextDecoder('utf-8').decode(bytes);
  }

  async function readJson(filePath) {
    if (getToken()) {
      try {
        var data = await api('/repos/' + OWNER + '/' + REPO + '/contents/' + filePath + '?ref=main&t=' + Date.now());
        return JSON.parse(decodeBase64(data.content));
      } catch (err) {
        // Token tidak valid atau tidak punya akses baca: coba jalur publik.
        console.warn('API baca gagal, pakai raw:', err.message);
      }
    }
    var res = await fetch('https://raw.githubusercontent.com/' + OWNER + '/' + REPO + '/main/' + filePath + '?t=' + Date.now());
    if (!res.ok) throw new Error('Gagal membaca ' + filePath + ' (' + res.status + ')');
    return res.json();
  }

  async function dispatch(workflow, inputs) {
    if (!getToken()) throw new Error('Simpan token GitHub dulu untuk mengirim perintah.');
    await api('/repos/' + OWNER + '/' + REPO + '/actions/workflows/' + workflow + '/dispatches', {
      method: 'POST',
      body: JSON.stringify({ ref: 'main', inputs: inputs || {} }),
    });
  }

  async function webAction(action, itemId, payload) {
    await dispatch('web-action.yml', {
      action: action,
      item_id: itemId || '',
      payload: JSON.stringify(payload || {}),
    });
  }

  function nextSlots(settings, count) {
    var slots = (settings.schedule && Array.isArray(settings.schedule.feedSlots) && settings.schedule.feedSlots.length)
      ? settings.schedule.feedSlots : DEFAULT_SLOTS;
    var now = Date.now();
    var wib = new Date(now + 7 * 3600 * 1000);
    wib.setUTCHours(0, 0, 0, 0);
    var midnight = wib.getTime() - 7 * 3600 * 1000;
    var out = [];
    for (var d = 0; d < 14 && out.length < count; d++) {
      for (var i = 0; i < slots.length && out.length < count; i++) {
        var t = midnight + d * 86400000 + slots[i] * 60000;
        if (t > now) out.push(t);
      }
    }
    return out;
  }

  function mediaLinks(item) {
    var m = item.media || {};
    var out = [];
    function add(label, url) { if (typeof url === 'string' && /^https?:\/\//.test(url)) out.push({ label: label, url: url }); }
    if (Array.isArray(m.carousel) && m.carousel.length) {
      m.carousel.forEach(function (u, i) { add('Slide ' + (i + 1) + (i === 0 ? ' (sampul)' : ''), u); });
    }
    if (m.feed && !m.carousel) add('Feed', m.feed);
    add('Video reel', m.feedVideo);
    if (m.storyVideo && m.storyVideo !== m.feedVideo) add('Video cerita', m.storyVideo);
    if (m.story && m.story !== m.feed && m.story !== m.storyVideo) add('Cerita', m.story);
    return out;
  }

  function chipsHtml(item) {
    var chips = [];
    chips.push('<span class="chip">🎛️ ' + esc(MODE_LABEL[item.mode] || item.mode || '-') + '</span>');
    if (item.category) chips.push('<span class="chip">🎨 Tema: ' + esc(item.category) + '</span>');
    if (item.style) chips.push('<span class="chip">🖋️ Gaya: ' + esc(styleLabel(item.style) || item.style) + '</span>');
    if ((item.mode === 'carousel' || (item.images && item.images.mode === 'carousel')) && item.style) {
      chips.push('<span class="chip">🎞️ Tema slide: ' + esc(carouselTheme(item.style)) + '</span>');
    }
    if (item.ideaFrom) chips.push('<span class="chip">🧠 ' + esc(item.ideaFrom) + '</span>');
    if (item.status === 'scheduled' && item.schedule) {
      chips.push('<span class="chip">📸 Feed: ' + esc(fmtWib(item.schedule.feed)) + '</span>');
      chips.push('<span class="chip">📱 Cerita: ' + esc(fmtWib(item.schedule.story)) + '</span>');
    }
    if (item.status === 'published' && item.publishedAt) {
      chips.push('<span class="chip">✅ Terbit: ' + esc(fmtWib(item.publishedAt)) + '</span>');
    }
    if (item.status === 'failed' && item.lastError) {
      chips.push('<span class="chip">⚠️ ' + esc(item.lastError.slice(0, 120)) + '</span>');
    }
    if (item.renderedAt && item.status === 'review') chips.push('<span class="chip">Dirender: ' + esc(fmtWib(item.renderedAt)) + '</span>');
    return chips.join('');
  }

  function linksHtml(item) {
    var links = mediaLinks(item);
    var html = '';
    if (links.length) {
      html += '<div class="links">' + links.map(function (l) {
        return '<a href="' + esc(l.url) + '" target="_blank" rel="noopener">🔗 ' + esc(l.label) + '</a>';
      }).join('') + '</div>';
      html += '<div class="meta">Media di Supabase (tautan saja; dihapus otomatis setelah 7 hari atau saat dibatalkan).</div>';
    } else if (item.mediaDeletedAt) {
      html += '<div class="meta">🗑️ Media sudah dihapus dari Supabase (' + esc(item.mediaDeletedReason || 'dibatalkan/kedaluwarsa') + ').</div>';
    }
    if (item.published && item.published.feed && item.published.feed.permalink) {
      html += '<div class="links"><a href="' + esc(item.published.feed.permalink) + '" target="_blank" rel="noopener">📸 Postingan Instagram</a>';
      if (item.published.facebook && item.published.facebook.permalink) {
        html += '<a href="' + esc(item.published.facebook.permalink) + '" target="_blank" rel="noopener">📘 Postingan Facebook</a>';
      }
      html += '</div>';
    }
    return html;
  }

  function actionsHtml(item) {
    if (!getToken()) return '<div class="meta">Simpan token GitHub untuk menyetujui, merevisi, atau menolak.</div>';
    var b = [];
    function btn(action, label, cls) {
      return '<button type="button" class="btn small ' + (cls || '') + '" data-action="' + action + '" data-id="' + esc(item.id) + '">' + label + '</button>';
    }
    var hasFeedPublished = item.published && item.published.feed;
    if (item.status === 'review') {
      if (item.images) {
        b.push(btn('approve', '✅ Setujui & jadwalkan'));
        b.push(btn('now', '🚀 Terbitkan sekarang', 'accent'));
      }
      b.push(btn('revise', '✏️ Revisi / beri arahan'));
      b.push(btn('reject', '❌ Tolak', 'danger'));
    } else if (item.status === 'scheduled' && !hasFeedPublished) {
      b.push(btn('revise', '✏️ Revisi / beri arahan'));
      b.push(btn('reject', '❌ Batalkan', 'danger'));
    } else if (item.status === 'failed') {
      b.push(btn('retry', '🔄 Jadwalkan ulang'));
      b.push(btn('reject', '❌ Batalkan', 'danger'));
    }
    return b.length ? '<div class="actions">' + b.join('') + '</div>' : '';
  }

  function itemHtml(item) {
    var pts = Array.isArray(item.points) && item.points.length
      ? '<ol class="points">' + item.points.map(function (p) { return '<li>' + esc(p) + '</li>'; }).join('') + '</ol>'
      : '';
    var brief = item.brief && (item.brief.topik || item.brief.arahan)
      ? '<div class="meta">🎯 Arahan: ' + esc([item.brief.topik, item.brief.arahan].filter(Boolean).join(' — ')) + '</div>'
      : '';
    var cap = item.caption ? '<div class="caption">' + esc(item.caption) + '</div>' : '';
    return '<article class="item" data-id="' + esc(item.id) + '">' +
      '<div class="item-top"><div><h3>' + esc(item.title || '(tanpa judul)') + '</h3>' +
      '<div class="meta">ID: ' + esc(item.id) + ' · ' + esc(STATUS_LABEL[item.status] || item.status) + '</div></div></div>' +
      '<div class="chips">' + chipsHtml(item) + '</div>' + brief + pts + cap + linksHtml(item) + actionsHtml(item) + '</article>';
  }

  function fillList(id, items, emptyText) {
    var el = $(id);
    if (!items.length) { el.innerHTML = '<p class="empty">' + esc(emptyText) + '</p>'; return; }
    el.innerHTML = items.map(itemHtml).join('');
  }

  function renderSummary() {
    var items = state.queue.items || [];
    var settings = state.settings || {};
    var review = items.filter(function (i) { return i.status === 'review'; });
    var working = review.filter(function (i) { return !i.images; }).length;
    var waiting = review.length - working;
    var scheduled = items.filter(function (i) { return i.status === 'scheduled'; }).length;
    var published = items.filter(function (i) { return i.status === 'published'; }).length;
    var focus = settings.focus || {};
    var focusOn = focus.aktif !== false && (focus.topik || focus.arahan);
    var cards = [
      ['Mode aktif', MODE_LABEL[settings.mode] || settings.mode || '-'],
      ['Konten terjadwal', scheduled + ' konten'],
      ['Menunggu persetujuan', waiting + ' siap · ' + working + ' diproses'],
      ['Sudah terbit', published + ' konten'],
      ['Persetujuan otomatis', settings.autoApprove === true ? 'AKTIF' : 'mati'],
      ['Fokus pengguna', focusOn ? 'AKTIF' : 'tidak dipakai'],
    ];
    $('summary').innerHTML = cards.map(function (c) {
      return '<div class="stat"><div class="label">' + esc(c[0]) + '</div><div class="value">' + esc(c[1]) + '</div></div>';
    }).join('');
  }

  function renderPlan() {
    var settings = state.settings || {};
    var focus = settings.focus || {};
    var focusOn = focus.aktif !== false && (focus.topik || focus.arahan);
    var slots = nextSlots(settings, 6);
    var sched = settings.schedule || {};
    var storyDelta = typeof sched.storyDelta === 'number' ? sched.storyDelta : 30;
    var html = '<div class="plan-slots">' + slots.map(function (t) {
      return '<span class="slot">📸 ' + esc(fmtWib(t)) + '</span>';
    }).join('') + '</div>';
    html += '<p class="muted">Jam feed mengikuti pengaturan jadwal (' + esc((sched.feedSlots || DEFAULT_SLOTS).map(function (m) {
      return String(Math.floor(m / 60)).padStart(2, '0') + ':' + String(m % 60).padStart(2, '0');
    }).join(', ')) + ' WIB), geseran acak ±' + esc(typeof sched.jitterMinutes === 'number' ? sched.jitterMinutes : 12) +
      ' menit, cerita ' + esc(storyDelta) + ' menit setelah feed. Tiap slot kosong akan diisi konten baru yang disetujui.</p>';
    if (focusOn) {
      html += '<div class="brief-box"><b>🎯 Fokus konten berikutnya:</b> ' +
        esc([focus.topik ? 'Topik: ' + focus.topik : '', focus.arahan ? 'Arahan: ' + focus.arahan : ''].filter(Boolean).join(' · ')) + '</div>';
    } else {
      html += '<div class="meta">Belum ada fokus khusus. Isi bagian "Arahkan Konten" bila ingin mengarahkan topik/isi.</div>';
    }
    $('plan-info').innerHTML = html;
    if ($('render-slots')) {
      $('render-slots').innerHTML = nextSlots(settings, 12).map(function (t) {
        return '<span class="slot">📸 ' + esc(fmtWib(t)) + '</span>';
      }).join('');
    }
    renderBatchInfo();
  }

  // Hitung slot feed 7 hari ke depan dan berapa yang masih kosong.
  function weekCapacity() {
    var settings = state.settings || {};
    var items = state.queue.items || [];
    var slots = (settings.schedule && Array.isArray(settings.schedule.feedSlots) && settings.schedule.feedSlots.length)
      ? settings.schedule.feedSlots : DEFAULT_SLOTS;
    var now = Date.now();
    var wib = new Date(now + 7 * 3600 * 1000);
    wib.setUTCHours(0, 0, 0, 0);
    var midnight = wib.getTime() - 7 * 3600 * 1000;
    var total = 0;
    for (var d = 0; d < 7; d++) {
      for (var i = 0; i < slots.length; i++) {
        if (midnight + d * 86400000 + slots[i] * 60000 > now) total++;
      }
    }
    var end = now + 7 * 86400000;
    var scheduled = items.filter(function (it) {
      if (it.status !== 'scheduled' || !it.schedule || !it.schedule.feed) return false;
      var t = new Date(it.schedule.feed).getTime();
      return t >= now && t <= end;
    }).length;
    var review = items.filter(function (it) { return it.status === 'review'; }).length;
    var used = Math.min(total, scheduled + review);
    return { total: total, scheduled: scheduled, review: review, free: Math.max(0, total - used) };
  }

  function renderBatchInfo() {
    var el = $('batch-info');
    if (!el) return;
    var c = weekCapacity();
    el.innerHTML =
      '<div class="batch-stat"><div class="label">Slot feed 7 hari</div><div class="value">' + c.total + '</div></div>' +
      '<div class="batch-stat"><div class="label">Sudah terjadwal</div><div class="value">' + c.scheduled + '</div></div>' +
      '<div class="batch-stat"><div class="label">Menunggu persetujuan</div><div class="value">' + c.review + '</div></div>' +
      '<div class="batch-stat free"><div class="label">Slot masih kosong</div><div class="value">' + c.free + '</div></div>';
    var input = $('batch-count');
    if (input && !state.batchTouched) {
      input.value = c.free > 0 ? Math.min(c.free, 60) : 1;
    }
  }

  async function runBatch(count, pattern, note) {
    if (!getToken()) throw new Error('Simpan token GitHub dulu untuk mengirim perintah.');
    var n = Math.max(1, Math.min(60, parseInt(count, 10) || 1));
    if (n > 60) n = 60;
    await dispatch('plan.yml', {
      mode: pattern === 'auto' ? '' : pattern,
      revision_of: '',
      note: note || '',
      count: String(n),
    });
  }

  function focusSnapshot(settings) {
    var s = settings || {};
    var f = s.focus || {};
    return {
      mode: s.mode || 'single',
      autoApprove: s.autoApprove === true,
      focus: { aktif: f.aktif !== false, topik: f.topik || '', arahan: f.arahan || '' },
    };
  }

  function focusFormValues() {
    return {
      mode: $('f-mode').value,
      autoApprove: $('f-auto').checked,
      focus: {
        aktif: $('f-aktif').checked,
        topik: $('f-topik').value.trim(),
        arahan: $('f-arahan').value.trim(),
      },
    };
  }

  function sameFocus(a, b) {
    if (!a || !b) return false;
    return a.mode === b.mode && a.autoApprove === b.autoApprove &&
      a.focus.aktif === b.focus.aktif && a.focus.topik === b.focus.topik &&
      a.focus.arahan === b.focus.arahan;
  }

  // Form berisi perubahan yang belum dikirim ke server.
  function focusDirty() {
    return state.focusBaseline !== null && !sameFocus(focusFormValues(), state.focusBaseline);
  }

  function updateFocusHints() {
    var topik = $('f-topik').value || '';
    var arahan = $('f-arahan').value || '';
    $('c-topik').textContent = topik.length + '/120';
    $('c-arahan').textContent = arahan.length + '/800';
    $('focus-warn').hidden = !($('f-aktif').checked && !topik.trim());
    var badge = $('f-dirty');
    if (focusDirty()) {
      badge.hidden = false;
      badge.textContent = 'Perubahan belum disimpan';
      badge.className = 'badge warn';
    } else if (state.focusPending) {
      badge.hidden = false;
      badge.textContent = 'Menyimpan...';
      badge.className = 'badge';
    } else {
      badge.hidden = true;
    }
  }

  function fillFocusForm() {
    var settings = state.settings || {};
    var f = settings.focus || {};
    $('f-mode').value = settings.mode || 'single';
    $('f-auto').checked = settings.autoApprove === true;
    $('f-topik').value = f.topik || '';
    $('f-arahan').value = f.arahan || '';
    $('f-aktif').checked = f.aktif !== false;
    state.focusBaseline = focusSnapshot(settings);
    updateFocusHints();
  }

  function renderLists() {
    var items = (state.queue.items || []).slice().reverse();
    var review = items.filter(function (i) { return i.status === 'review'; });
    var scheduled = items.filter(function (i) { return i.status === 'scheduled'; })
      .sort(function (a, b) { return new Date((a.schedule && a.schedule.feed) || 0) - new Date((b.schedule && b.schedule.feed) || 0); });
    var published = items.filter(function (i) { return i.status === 'published'; })
      .sort(function (a, b) { return new Date(b.publishedAt || 0) - new Date(a.publishedAt || 0); })
      .slice(0, 20);
    var other = items.filter(function (i) { return ['failed', 'rejected', 'revisi'].indexOf(i.status) >= 0; })
      .sort(function (a, b) { return new Date(b.createdAt || 0) - new Date(a.createdAt || 0); })
      .slice(0, 15);

    $('count-review').textContent = review.length;
    $('count-scheduled').textContent = scheduled.length;
    $('count-published').textContent = (state.queue.items || []).filter(function (i) { return i.status === 'published'; }).length;
    $('count-other').textContent = other.length;

    fillList('list-review', review, 'Tidak ada konten yang sedang diproses atau menunggu persetujuan.');
    fillList('list-scheduled', scheduled, 'Belum ada konten terjadwal.');
    fillList('list-published', published, 'Belum ada konten terbit.');
    fillList('list-other', other, 'Tidak ada konten gagal atau dibatalkan.');
  }

  function renderAll() {
    renderSummary();
    renderPlan();
    renderLists();
  }

  async function refresh() {
    $('sync').textContent = 'memuat...';
    try {
      var results = await Promise.all([readJson('content/queue.json'), readJson('content/settings.json')]);
      state.queue = results[0] || { items: [] };
      state.settings = results[1] || {};
      if (state.focusPending &&
          (sameFocus(state.focusPending, focusSnapshot(state.settings)) || Date.now() - state.focusPendingAt > 90000)) {
        state.focusPending = null;
      }
      if (state.focusBaseline === null) {
        fillFocusForm();
      } else if (state.focusPending || focusDirty()) {
        // Jangan timpa isian yang belum dikirim ke server.
        updateFocusHints();
      } else {
        fillFocusForm();
      }
      renderAll();
      $('sync').textContent = 'Diperbarui ' + new Date().toLocaleTimeString('id-ID');
    } catch (err) {
      $('sync').textContent = 'Gagal memuat';
      toast('Gagal memuat data: ' + err.message, true);
    }
  }

  function showTokenState() {
    var has = Boolean(getToken());
    $('token-status').textContent = has
      ? 'Token tersimpan di browser ini. Tombol kontrol aktif.'
      : 'Belum ada token: panel dalam mode lihat saja.';
    $('token-toggle').hidden = false;
    if ($('side-token')) {
      $('side-token').textContent = has ? 'Kontrol aktif' : 'Mode lihat saja';
    }
  }

  function showView(name) {
    if (!VIEWS[name]) name = 'ringkasan';
    var views = document.querySelectorAll('.view');
    for (var i = 0; i < views.length; i++) views[i].hidden = views[i].getAttribute('data-view') !== name;
    var navs = document.querySelectorAll('[data-nav]');
    for (var j = 0; j < navs.length; j++) {
      navs[j].classList.toggle('active', navs[j].getAttribute('data-nav') === name && navs[j].classList.contains('nav-item'));
    }
    $('page-title').textContent = VIEWS[name][0];
    $('page-sub').textContent = VIEWS[name][1];
    if (location.hash !== '#' + name) history.replaceState(null, '', '#' + name);
  }

  async function handleAction(action, itemId) {
    if (state.busy) return;
    try {
      if (action === 'approve') {
        await webAction('approve', itemId);
        toast('Perintah setujui dikirim. Konten akan masuk jadwal.');
      } else if (action === 'now') {
        if (!confirm('Terbitkan konten ini sekarang ke Instagram/Facebook?')) return;
        await webAction('now', itemId);
        toast('Perintah terbit sekarang dikirim. Hasil menyusul di Telegram.');
      } else if (action === 'retry') {
        await webAction('retry', itemId);
        toast('Konten dijadwalkan ulang.');
      } else if (action === 'reject') {
        if (!confirm('Batalkan konten ini? Media di Supabase ikut dihapus.')) return;
        await webAction('reject', itemId);
        toast('Konten dibatalkan dan media akan dihapus.');
      } else if (action === 'revise') {
        var note = prompt('Tulis arahan revisi / diskusi untuk editor (boleh kosong):', '');
        if (note === null) return;
        await webAction('revise', itemId, { note: note });
        toast('Konten dikirim ke editor untuk direvisi.');
      }
      state.busy = true;
      setTimeout(function () { state.busy = false; refresh(); }, 10000);
      setTimeout(refresh, 22000);
      setTimeout(refresh, 40000);
    } catch (err) {
      toast(err.message, true);
    }
  }

  function bind() {
    $('refresh').addEventListener('click', function () {
      if (!state.busy) refresh();
    });

    document.querySelectorAll('[data-nav]').forEach(function (el) {
      el.addEventListener('click', function () {
        showView(el.getAttribute('data-nav'));
      });
    });
    window.addEventListener('hashchange', function () {
      showView(location.hash.replace('#', ''));
    });

    if ($('batch-count')) {
      $('batch-count').addEventListener('input', function () { state.batchTouched = true; });
    }
    $('batch-run').addEventListener('click', async function () {
      if (state.busy) return;
      var n = parseInt($('batch-count').value, 10) || 1;
      n = Math.max(1, Math.min(60, n));
      var pattern = $('batch-pattern').value;
      if (!confirm('Render ' + n + ' konten sekarang? Konten akan masuk daftar Menunggu Persetujuan (atau langsung terjadwal bila persetujuan otomatis aktif).')) return;
      try {
        await runBatch(n, pattern, $('batch-note').value.trim());
        toast('Permintaan render ' + n + ' konten dikirim. Konten muncul bertahap dalam beberapa menit.');
        state.busy = true;
        setTimeout(function () { state.busy = false; refresh(); }, 20000);
        setTimeout(refresh, 45000);
        setTimeout(refresh, 90000);
      } catch (err) { toast(err.message, true); }
    });
    $('batch-week').addEventListener('click', async function () {
      if (state.busy) return;
      var c = weekCapacity();
      if (!c.free) { toast('Semua slot 7 hari ke depan sudah terisi (terjadwal + menunggu persetujuan).', true); return; }
      var n = Math.min(c.free, 60);
      if (!confirm('Isi semua slot kosong 1 minggu ke depan: render ' + n + ' konten sekarang?')) return;
      try {
        await runBatch(n, 'auto', $('batch-note').value.trim());
        toast('Permintaan render ' + n + ' konten dikirim. Proses berjalan di GitHub Actions.');
        state.busy = true;
        setTimeout(function () { state.busy = false; refresh(); }, 20000);
        setTimeout(refresh, 45000);
        setTimeout(refresh, 90000);
      } catch (err) { toast(err.message, true); }
    });

    $('token-toggle').addEventListener('click', function () {
      $('token-form').hidden = !$('token-form').hidden;
    });
    $('token-save').addEventListener('click', function () {
      var v = $('token-input').value.trim();
      if (!v) { toast('Isi token GitHub dulu.', true); return; }
      setToken(v);
      $('token-input').value = '';
      showTokenState();
      toast('Token disimpan di browser ini.');
      refresh();
    });
    $('token-clear').addEventListener('click', function () {
      setToken('');
      showTokenState();
      renderAll();
      toast('Token dihapus dari browser ini.');
    });

    ['f-mode', 'f-auto', 'f-topik', 'f-arahan', 'f-aktif'].forEach(function (id) {
      $(id).addEventListener('input', updateFocusHints);
      $(id).addEventListener('change', updateFocusHints);
    });

    $('save-settings').addEventListener('click', async function () {
      if (state.busy) return;
      var payload = {
        mode: $('f-mode').value,
        autoApprove: $('f-auto').checked,
        focus: {
          aktif: $('f-aktif').checked,
          topik: $('f-topik').value.trim(),
          arahan: $('f-arahan').value.trim(),
        },
      };
      try {
        await webAction('set_settings', '', payload);
        state.focusBaseline = payload;
        state.focusPending = payload;
        state.focusPendingAt = Date.now();
        updateFocusHints();
        toast('Pengaturan & fokus dikirim. Data segar menyusul beberapa detik lagi.');
        state.busy = true;
        setTimeout(function () { state.busy = false; refresh(); }, 10000);
        setTimeout(refresh, 22000);
      } catch (err) { toast(err.message, true); }
    });

    $('create-now').addEventListener('click', async function () {
      if (state.busy) return;
      var mode = $('f-mode').value;
      var dirtyNote = focusDirty() ? ' Perubahan yang belum disimpan tidak ikut dipakai.' : '';
      if (!confirm('Buat 1 konten baru sekarang? Perencana & editor akan memakai fokus yang sudah disimpan.' + dirtyNote)) return;
      try {
        await dispatch('plan.yml', { mode: mode, revision_of: '', note: '' });
        toast('Tim perencana mulai bekerja. Konten baru muncul di daftar dalam 1–2 menit.');
        state.busy = true;
        setTimeout(function () { state.busy = false; refresh(); }, 15000);
        setTimeout(refresh, 30000);
        setTimeout(refresh, 50000);
      } catch (err) { toast(err.message, true); }
    });

    document.addEventListener('click', function (ev) {
      var t = ev.target.closest('[data-action]');
      if (!t) return;
      handleAction(t.getAttribute('data-action'), t.getAttribute('data-id'));
    });
  }

  bind();
  showTokenState();
  showView(location.hash.replace('#', '') || 'ringkasan');
  refresh();
  setInterval(function () {
    if (!document.hidden && !state.busy) refresh();
  }, 30000);
})();
