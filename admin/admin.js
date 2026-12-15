/* Kiek Admin – Moderation + Statistik. Schnittstelle: kiek-app/docs/admin-api.md
   Nur Publishable Key; was ein Admin darf, entscheidet die Datenbank (is_admin()). */
'use strict';

const SB_URL = 'https://lhexfnsxlrrvmmkjqlkp.supabase.co';
const SB_KEY = 'sb_publishable_FY2FYE_2rSFjROXIgXpE1g_n1nKNtmO';
const sb = supabase.createClient(SB_URL, SB_KEY, {
  auth: { persistSession: true, autoRefreshToken: true, storageKey: 'kiek-admin-auth', detectSessionInUrl: false },
});

const STORAGE_LIMIT = 1024 ** 3; // Free-Plan 1 GB
const REASONS = { sexuell: 'Nacktheit/sexuell', gewalt: 'Gewalt/Gefahr', hass: 'Hass/Mobbing', privat: 'Private Daten', spam: 'Spam/Werbung', sonstiges: 'Sonstiges' };
const TYPES = { room: 'Zimmer', comment: 'Kommentar', profile: 'Profil' };
const ACTIONS = { auto_hide: 'Automatisch ausgeblendet', hide: 'Ausgeblendet', remove: 'Entfernt', restore: 'Wiederhergestellt', dismiss: 'Verworfen', ban: 'Gesperrt', unban: 'Entsperrt' };
const STATUS = {
  published: ['Sichtbar', 'good'], visible: ['Sichtbar', 'good'], active: ['Aktiv', 'good'],
  hidden: ['Ausgeblendet', 'warn'], removed: ['Entfernt', 'crit'], banned: ['Gesperrt', 'crit'],
  draft: ['Entwurf', 'muted'], deleted: ['Gelöscht', 'muted'],
};

/* ---------- kleine Helfer ---------- */
const $ = (id) => document.getElementById(id);
function h(tag, attrs, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v == null || v === false) continue;
    if (k === 'class') el.className = v;
    else if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else el.setAttribute(k, v === true ? '' : v);
  }
  for (const kid of kids.flat()) {
    if (kid == null || kid === false) continue;
    el.append(kid instanceof Node ? kid : document.createTextNode(String(kid)));
  }
  return el;
}
const nf = new Intl.NumberFormat('de-DE');
const num = (n) => (n == null ? '–' : nf.format(n));
const pct = (x) => (x == null ? '–' : `${Math.round(x * 100)} %`);
function bytes(b) {
  if (!b) return '0 MB';
  if (b < 1024 ** 3) return `${(b / 1024 ** 2).toLocaleString('de-DE', { maximumFractionDigits: 1 })} MB`;
  return `${(b / 1024 ** 3).toLocaleString('de-DE', { maximumFractionDigits: 2 })} GB`;
}
const dayFmt = new Intl.DateTimeFormat('de-DE', { day: 'numeric', month: 'short' });
const dtFmt = new Intl.DateTimeFormat('de-DE', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
const day = (s) => dayFmt.format(new Date(s + 'T12:00:00'));
function ago(iso) {
  const m = Math.round((Date.now() - new Date(iso)) / 60000);
  if (m < 1) return 'gerade eben';
  if (m < 60) return `vor ${m} Min.`;
  const hrs = Math.round(m / 60);
  if (hrs < 48) return `vor ${hrs} Std.`;
  return `vor ${Math.round(hrs / 24)} Tagen`;
}
function statusEl(s) {
  const [label, cls] = STATUS[s] || [s, 'muted'];
  return h('span', { class: `status ${cls}` }, label);
}
function imgUrl(p) {
  if (!p) return null;
  return p.image_url || (p.image_path ? `${SB_URL}/storage/v1/object/public/rooms/${p.image_path}` : null);
}
let toastT;
function toast(text, err) {
  const t = $('toast');
  t.textContent = text; t.className = 'toast' + (err ? ' err' : ''); t.hidden = false;
  clearTimeout(toastT); toastT = setTimeout(() => (t.hidden = true), err ? 6000 : 3000);
}
function errText(e) {
  if (!e) return 'Unbekannter Fehler';
  if (e.code === '42501') return 'Keine Berechtigung (kein Admin).';
  if (e.code === 'P0002') return 'Nicht gefunden – vermutlich inzwischen gelöscht.';
  return e.message || String(e);
}

/* ---------- Ansichten ---------- */
const VIEWS = ['login', 'denied', 'uebersicht', 'meldungen', 'protokoll'];
function show(view) {
  for (const v of VIEWS) $('view-' + v).hidden = v !== view;
  const inApp = !['login', 'denied'].includes(view);
  $('tabs').hidden = !inApp; $('logout').hidden = !inApp;
  document.querySelectorAll('.tabs a').forEach((a) => a.classList.toggle('on', a.dataset.tab === view));
}
function route() {
  if (!state.admin) return;
  const tab = (location.hash || '#uebersicht').slice(1);
  const view = ['uebersicht', 'meldungen', 'protokoll'].includes(tab) ? tab : 'uebersicht';
  show(view);
  if (view === 'uebersicht') loadStats();
  if (view === 'meldungen') loadReports();
  if (view === 'protokoll') loadLog();
}

const state = { admin: false, reportFilter: 'open', online: null, stats: null, channel: null };

/* ---------- Login ---------- */
let loginEmail = '';
$('form-email').addEventListener('submit', async (e) => {
  e.preventDefault();
  const btn = e.submitter; btn.disabled = true; $('login-msg').textContent = '';
  loginEmail = $('email').value.trim().toLowerCase();
  const { error } = await sb.auth.signInWithOtp({ email: loginEmail, options: { shouldCreateUser: false } });
  btn.disabled = false;
  if (error) {
    const m = /signup|not allowed|not found/i.test(error.message) ? 'Zu dieser Adresse gibt es kein Kiek-Konto.'
      : /rate|seconds/i.test(error.message) ? 'Bitte kurz warten und dann nochmal versuchen.' : error.message;
    $('login-msg').textContent = m; return;
  }
  $('sent-to').textContent = loginEmail;
  $('form-email').hidden = true; $('form-code').hidden = false; $('code').focus();
});
$('form-code').addEventListener('submit', async (e) => {
  e.preventDefault();
  const btn = e.submitter; btn.disabled = true; $('login-msg').textContent = '';
  const { error } = await sb.auth.verifyOtp({ email: loginEmail, token: $('code').value.trim(), type: 'email' });
  btn.disabled = false;
  if (error) { $('login-msg').textContent = 'Der Code stimmt nicht oder ist abgelaufen.'; return; }
  $('code').value = '';
  await afterLogin();
});
$('back-email').addEventListener('click', () => { $('form-code').hidden = true; $('form-email').hidden = false; $('login-msg').textContent = ''; });

async function logout() {
  if (state.channel) { sb.removeChannel(state.channel); state.channel = null; }
  await sb.auth.signOut();
  state.admin = false; $('form-code').hidden = true; $('form-email').hidden = false;
  history.replaceState(null, '', location.pathname);
  show('login');
}
$('logout').addEventListener('click', logout);
$('denied-logout').addEventListener('click', logout);

async function afterLogin() {
  const { data, error } = await sb.rpc('is_admin');
  if (error || data !== true) { state.admin = false; show('denied'); return; }
  state.admin = true;
  startPresence();
  route();
}

/* ---------- Live online (nur zuhören, nicht track()) ---------- */
function startPresence() {
  if (state.channel) return;
  const ch = sb.channel('kiek-online');
  ch.on('presence', { event: 'sync' }, () => {
    state.online = Object.keys(ch.presenceState()).length;
    const el = $('online-v'); if (el) el.textContent = num(state.online);
  }).subscribe();
  state.channel = ch;
}

/* ---------- Übersicht ---------- */
let statsTimer;
async function loadStats() {
  clearTimeout(statsTimer);
  const { data, error } = await sb.rpc('admin_stats');
  if (error) { toast(errText(error), true); return; }
  state.stats = data;
  renderStats(data);
  statsTimer = setTimeout(() => { if (!$('view-uebersicht').hidden) loadStats(); }, 60000);
}
$('reload-stats').addEventListener('click', loadStats);

function tile(k, v, s, id) {
  return h('div', { class: 'tile' }, h('div', { class: 'k' }, k), h('div', { class: 'v', id }, v), s ? h('div', { class: 's' }, s) : null);
}
function reportAmpel(t) {
  if (!t.open_reports) return h('span', { class: 'status good' }, 'Alles erledigt');
  const hrs = t.oldest_open_report_hours ?? 0;
  const cls = hrs >= 24 ? 'crit' : hrs >= 12 ? 'warn' : 'good';
  const txt = hrs >= 24 ? `Älteste ${Math.floor(hrs)} Std. – über 24 Std.!` : `Älteste ${hrs.toLocaleString('de-DE')} Std.`;
  return h('span', { class: `status ${cls}` }, txt);
}

function renderStats(s) {
  const t = s.totals;
  $('stats-time').textContent = 'Stand ' + dtFmt.format(new Date(s.generated_at));
  setBadge(t.open_reports);
  const today = s.daily[s.daily.length - 1] || {};

  const online = h('div', { class: 'tile' },
    h('div', { class: 'k' }, h('span', { class: 'live', 'aria-hidden': 'true' }), 'Gerade online'),
    h('div', { class: 'v', id: 'online-v' }, state.online == null ? '…' : num(state.online)),
    h('div', { class: 's' }, 'App im Vordergrund, live'));
  const rep = h('div', { class: 'tile' }, h('div', { class: 'k' }, 'Offene Meldungen'),
    h('div', { class: 'v' }, num(t.open_reports)), h('div', { class: 's' }, reportAmpel(t)));
  $('hero').replaceChildren(
    online,
    tile('Aktiv heute', num(s.active.dau), `Woche ${num(s.active.wau)} · Monat ${num(s.active.mau)}`),
    tile('Profile', num(t.profiles), `+${num(today.new_accounts || 0)} neue Konten heute`),
    tile('Zimmer online', num(t.rooms.published), `+${num(today.new_rooms || 0)} heute`),
    rep,
    tile('Warteliste', num(t.waitlist), 'Einträge auf kiekapp.de'),
  );

  const metrics = [
    ['active', 'Aktive', 'Nutzer pro Tag (App geöffnet)', 'avg'],
    ['new_accounts', 'Neue Konten', 'pro Tag', 'sum'],
    ['new_rooms', 'Neue Zimmer', 'pro Tag', 'sum'],
    ['likes', 'Likes', 'pro Tag', 'sum'],
    ['comments', 'Kommentare', 'pro Tag', 'sum'],
  ];
  $('daily').replaceChildren(...metrics.map(([k, label, sub, agg]) => barChart(s.daily, k, label, sub, agg)));

  const f = s.funnel, base = f.accounts || 0;
  const share = (n) => (base ? ` ${Math.round((n / base) * 100)} %` : '');
  $('funnel').replaceChildren(
    hbar('Konto erstellt', f.accounts, base, ''),
    hbar('Profil angelegt', f.with_profile, base, share(f.with_profile)),
    hbar('≥ 1 Zimmer gepostet', f.with_room, base, share(f.with_room)),
    h('p', { class: 'hint', style: 'margin:14px 0 0' },
      `Letzte 30 Tage: ${num(f.posters_30d)} von ${num(f.active_30d)} Aktiven haben gepostet (${pct(f.poster_share_30d)}).`),
  );

  const prov = Object.entries(s.providers || {}).sort((a, b) => b[1] - a[1]);
  const pmax = Math.max(1, ...prov.map((p) => p[1]));
  const pname = { apple: 'Apple', google: 'Google', email: 'E-Mail-Code' };
  $('providers').replaceChildren(...(prov.length ? prov.map(([k, v]) => hbar(pname[k] || k, v, pmax, '')) : [h('p', { class: 'empty' }, 'Noch keine Konten.')]));

  $('retention').replaceChildren(retentionTable(s.retention || []));
  $('top').replaceChildren(...topRooms(s.top_rooms || []));

  const used = s.storage?.bytes || 0, ratio = Math.min(1, used / STORAGE_LIMIT);
  $('storage').replaceChildren(
    h('div', { class: 'chart' }, h('div', { class: 'top' }, h('b', null, bytes(used)), h('span', null, `${(ratio * 100).toLocaleString('de-DE', { maximumFractionDigits: 1 })} % von 1 GB`))),
    h('div', { class: 'meter', role: 'img', 'aria-label': `${Math.round(ratio * 100)} Prozent belegt` }, h('div', { style: `width:${ratio * 100}%` })),
    h('p', { class: 'hint', style: 'margin:0' }, `${num(s.storage?.files)} Dateien`,
      ratio > 0.8 ? ' · ' : '', ratio > 0.8 ? h('span', { class: 'status warn' }, 'Bald voll – Plan prüfen') : null),
  );

  const kv = [
    ['Auth-Konten', t.auth_accounts], ['Konten ohne Profil', t.accounts_without_profile], ['Gesperrt', t.banned],
    ['Zimmer ausgeblendet', t.rooms.hidden], ['Zimmer entfernt', t.rooms.removed], ['Entwürfe', t.rooms.draft],
    ['Demo-Zimmer', t.demo_rooms], ['Likes', t.likes], ['Kommentare', t.comments], ['Folgen', t.follows], ['Blockierungen', t.blocks],
  ];
  $('totals').replaceChildren(h('div', { class: 'kv' }, kv.flatMap(([k, v]) => [h('span', null, k), h('span', null, num(v))])));
}

function hbar(label, n, max, extra) {
  const w = max ? Math.max(0, Math.min(1, (n || 0) / max)) * 100 : 0;
  return h('div', { class: 'hbar' }, h('span', { class: 'l' }, label),
    h('div', { class: 't' }, h('div', { class: 'f', style: `width:${w}%` })),
    h('span', { class: 'n' }, num(n), extra ? h('small', null, extra.trim()) : null));
}

/* Balkendiagramm: eine Reihe, 30 Tage, Hover-Tooltip */
const SVGNS = 'http://www.w3.org/2000/svg';
function s(tag, attrs) { const el = document.createElementNS(SVGNS, tag); for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v); return el; }
function niceMax(m) { if (m <= 4) return 4; const p = 10 ** Math.floor(Math.log10(m)); for (const f of [1, 2, 2.5, 5, 10]) if (f * p >= m) return f * p; return 10 * p; }
function barChart(daily, key, label, sub, agg) {
  const vals = daily.map((d) => d[key] || 0);
  const total = vals.reduce((a, b) => a + b, 0);
  const max = niceMax(Math.max(...vals, 0));
  const W = 300, H = 96, n = vals.length, gap = 2, bw = (W - gap * (n - 1)) / n;
  const svg = s('svg', { viewBox: `0 0 ${W} ${H + 2}`, role: 'img', 'aria-label': `${label}: ${vals.join(', ')}` });
  svg.append(s('line', { class: 'grid', x1: 0, x2: W, y1: 0.5, y2: 0.5 }));
  const tmax = s('text', { x: W, y: -4, 'text-anchor': 'end' }); tmax.textContent = num(max); svg.append(tmax);
  vals.forEach((v, i) => {
    const x = i * (bw + gap), bh = v ? Math.max(2, (v / max) * H) : 0;
    const g = s('g', {});
    if (bh) {
      const r = Math.min(2, bw / 2, bh);
      g.append(s('path', { class: 'bar', d: `M${x},${H} V${H - bh + r} Q${x},${H - bh} ${x + r},${H - bh} H${x + bw - r} Q${x + bw},${H - bh} ${x + bw},${H - bh + r} V${H} Z` }));
      g.lastChild.style.fill = 'var(--sand)';
    }
    const hit = s('rect', { class: 'hit', x: x - gap / 2, y: 0, width: bw + gap, height: H });
    const show = (ev) => { g.classList.add('on'); if (g.firstChild && g.firstChild.style) g.firstChild.style.fill = 'var(--cream)'; tip(ev, day(daily[i].day), `${num(v)} ${label}`); };
    const hide = () => { g.classList.remove('on'); if (g.firstChild && g.firstChild.style) g.firstChild.style.fill = 'var(--sand)'; untip(); };
    hit.addEventListener('pointerenter', show); hit.addEventListener('pointermove', show);
    hit.addEventListener('pointerleave', hide); hit.addEventListener('pointerdown', show);
    g.append(hit); svg.append(g);
  });
  svg.append(s('line', { class: 'base', x1: 0, x2: W, y1: H + 0.5, y2: H + 0.5 }));
  const headline = agg === 'avg' ? `Ø ${(total / n).toLocaleString('de-DE', { maximumFractionDigits: 1 })}` : num(total);
  return h('div', { class: 'card chart', style: 'margin:0' },
    h('div', { class: 'top' }, h('span', null, label), h('b', null, headline)),
    h('div', { class: 'sub' }, agg === 'avg' ? `${sub}, Durchschnitt` : `${sub}, Summe 30 Tage`),
    svg,
    h('div', { class: 'ax' }, h('span', null, day(daily[0].day)), h('span', null, 'heute')));
}
function tip(ev, title, text) {
  const t = $('tip'); t.replaceChildren(h('b', null, title), ' · ', text); t.hidden = false;
  t.style.left = ev.clientX + 'px'; t.style.top = ev.clientY + 'px';
}
function untip() { $('tip').hidden = true; }
document.addEventListener('scroll', untip, { passive: true });

function retentionTable(rows) {
  if (!rows.length) return h('p', { class: 'empty' }, 'Noch keine Kohorten.');
  const cell = (x) => {
    const td = h('td', { class: 'cell' }, pct(x));
    if (x != null) td.style.background = `rgba(226,211,186,${0.08 + x * 0.5})`;
    return td;
  };
  return h('table', null,
    h('thead', null, h('tr', null, h('th', null, 'Woche ab'), h('th', null, 'Neue'), h('th', null, 'Tag 1'), h('th', null, 'Tag 7'), h('th', null, 'Tag 30'))),
    h('tbody', null, rows.slice().reverse().map((r) => h('tr', null, h('td', null, day(r.week_start)), h('td', null, num(r.size)), cell(r.day1), cell(r.day7), cell(r.day30)))));
}

function topRooms(rows) {
  if (!rows.length) return [h('p', { class: 'empty' }, 'Diese Woche noch keine Likes, Kommentare oder Merken.')];
  return rows.map((r) => {
    const src = imgUrl(r);
    return h('div', { class: 'room' },
      src ? h('a', { href: src, target: '_blank', rel: 'noopener' }, h('img', { class: 'thumb', src, alt: '', loading: 'lazy' })) : h('div', { class: 'thumb' }),
      h('div', null, h('div', { class: 't' }, r.title, r.is_demo ? h('span', { class: 'status muted', style: 'margin-left:8px' }, 'Demo') : null),
        h('div', { class: 'h' }, `@${r.handle} · ♥ ${num(r.likes_7d)} · 💬 ${num(r.comments_7d)} · Gemerkt ${num(r.saves_7d)}`)),
      h('div', { class: 'n' }, h('b', null, num(r.score)), `${num(r.views_7d)} Aufrufe`));
  });
}

function setBadge(n) { const b = $('badge'); b.hidden = !n; b.textContent = n > 99 ? '99+' : String(n || ''); }

/* ---------- Meldungen ---------- */
$('report-filter').addEventListener('click', (e) => {
  const b = e.target.closest('button'); if (!b) return;
  state.reportFilter = b.dataset.s;
  $('report-filter').querySelectorAll('button').forEach((x) => x.classList.toggle('on', x === b));
  loadReports();
});
$('reload-reports').addEventListener('click', () => loadReports());

async function loadReports() {
  const box = $('reports');
  const { data, error } = await sb.rpc('admin_reports', { p_status: state.reportFilter });
  if (error) { toast(errText(error), true); return; }
  if (state.reportFilter === 'open') setBadge(data.reduce((a, r) => a + r.report_count, 0));
  if (!data.length) {
    box.replaceChildren(h('div', { class: 'card' }, h('p', { class: 'empty' }, state.reportFilter === 'open' ? 'Keine offenen Meldungen. 🎉' : 'Nichts hier.')));
    return;
  }
  box.replaceChildren(...data.map(reportCard));
}

function reportCard(r) {
  const p = r.preview;
  const note = h('input', { type: 'text', placeholder: 'Notiz fürs Protokoll (optional)', maxlength: 500, 'aria-label': 'Notiz' });
  const act = async (btn, fn, confirmText) => {
    if (confirmText && !confirm(confirmText)) return;
    card.querySelectorAll('button').forEach((b) => (b.disabled = true));
    const { error } = await fn(note.value.trim() || null);
    if (error) { toast(errText(error), true); card.querySelectorAll('button').forEach((b) => (b.disabled = false)); return; }
    toast(`${btn} ✓`); loadReports();
  };
  const moderate = (action) => (n) => sb.rpc('admin_moderate', { p_target_type: r.target_type, p_target_id: r.target_id, p_action: action, p_note: n });
  const B = (label, cls, fn, conf) => h('button', { class: `act ${cls || ''}`, type: 'button', onclick: () => act(label, fn, conf) }, label);

  const buttons = [];
  const st = r.target_status;
  if (r.target_type !== 'profile' && st !== 'deleted') {
    if (st === 'published' || st === 'visible') buttons.push(B('Ausblenden', 'primary', moderate('hide')));
    if (st !== 'removed') buttons.push(B('Entfernen', 'danger', moderate('remove'), `${TYPES[r.target_type]} endgültig entfernen?`));
    if (st === 'hidden' || st === 'removed') buttons.push(B('Wiederherstellen', '', moderate('restore'), 'Wieder sichtbar machen? Offene Meldungen werden verworfen.'));
  }
  if (r.report_count && state.reportFilter !== 'dismissed') buttons.push(B('Verwerfen', '', moderate('dismiss')));
  if (r.owner_profile_id) {
    buttons.push(r.owner_banned
      ? B(`@${r.owner_handle} entsperren`, '', (n) => sb.rpc('admin_unban', { p_profile_id: r.owner_profile_id, p_note: n }), `@${r.owner_handle} entsperren?`)
      : B(`@${r.owner_handle} sperren`, 'danger', (n) => sb.rpc('admin_ban', { p_profile_id: r.owner_profile_id, p_note: n }),
        `@${r.owner_handle} sperren? Alle Inhalte werden für andere unsichtbar, die Person kann nichts mehr posten.`));
  }

  let body;
  if (!p) body = h('div', { class: 'body' }, h('p', { class: 'empty' }, 'Inhalt wurde gelöscht.'));
  else if (r.target_type === 'room') {
    const src = imgUrl(p);
    body = [
      src ? h('div', { class: 'pano' }, h('a', { href: src, target: '_blank', rel: 'noopener', title: 'Ganzes Bild öffnen' }, h('img', { src, alt: `Panorama ${p.title}`, loading: 'lazy' }))) : null,
      h('div', { class: 'body' }, h('div', { class: 'title' }, p.title), p.caption ? h('p', { class: 'soft', style: 'margin:4px 0 0' }, p.caption) : null),
    ];
  } else if (r.target_type === 'comment') {
    body = h('div', { class: 'body' }, h('div', { class: 'quote' }, p.body));
  } else {
    body = h('div', { class: 'body' }, h('div', { class: 'title' }, p.display_name, ' ', h('span', { class: 'soft' }, `@${p.handle}`)), p.bio ? h('div', { class: 'quote' }, p.bio) : null);
  }

  const card = h('article', { class: 'report' },
    h('div', { class: 'rh' }, h('span', { class: 'type' }, TYPES[r.target_type]), statusEl(st),
      r.owner_banned && r.target_type !== 'profile' ? statusEl('banned') : null,
      h('span', { class: 'count' }, `${r.report_count}× gemeldet`),
      h('span', { class: 'when', title: `erste ${dtFmt.format(new Date(r.first_reported_at))}, letzte ${dtFmt.format(new Date(r.last_reported_at))}` }, `seit ${ago(r.first_reported_at).replace('vor ', '')}`)),
    body,
    h('div', { class: 'body' },
      h('div', { class: 'chips' }, r.reasons.map((x) => h('span', { class: 'chip' }, REASONS[x.reason] || x.reason, h('b', null, `${x.count}`)))),
      r.notes.length ? h('ul', { class: 'notes' }, r.notes.map((n) => h('li', null, `„${n}“`))) : null,
      h('div', { class: 'owner' }, r.owner_handle ? `Von @${r.owner_handle}` : 'Besitzer gelöscht')),
    buttons.length ? h('div', { class: 'actions' }, note, buttons) : null);
  return card;
}

/* ---------- Protokoll ---------- */
$('reload-log').addEventListener('click', () => loadLog());
async function loadLog() {
  const { data, error } = await sb.rpc('admin_log', { p_limit: 200 });
  if (error) { toast(errText(error), true); return; }
  if (!data.length) { $('log').replaceChildren(h('p', { class: 'empty', style: 'padding:20px' }, 'Noch keine Einträge.')); return; }
  $('log').replaceChildren(...data.map((l) => h('div', { class: 'logrow' },
    h('span', { class: 'd' }, dtFmt.format(new Date(l.created_at))),
    h('span', { class: 'a' }, ACTIONS[l.action] || l.action),
    h('span', { class: 'x' }, `${TYPES[l.target_type] || l.target_type} ${l.target_id.slice(0, 8)}`,
      h('small', null, [l.admin_email || 'automatisch', l.note].filter(Boolean).join(' · '))))));
}

/* ---------- Start ---------- */
window.addEventListener('hashchange', route);
(async () => {
  const { data } = await sb.auth.getSession();
  if (data.session) await afterLogin(); else show('login');
})();
