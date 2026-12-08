import { el, bus, fmtTime, toast, clamp } from './util.js';
import { icon, ic } from './icons.js';
import { t } from './i18n.js';
import { player } from './player.js';
import { titleOf, artistOf, albumOf, lc, coverBox, setCover } from './meta.js';
import { showMenu, menuAtButton, songMenuItems, promptDialog, confirmDialog, openPlaylistPicker } from './dialogs.js';
import { buildPlayer, openPlayer, closePlayer, isPlayerOpen } from './nowplaying.js';
import { buildLyrics, openLyrics, closeLyrics, isLyricsOpen } from './lyrics.js';
import { renderSettings, openHelp } from './settings.js';
import { ready } from './bridge.js';

const $ = (id) => document.getElementById(id);
const view = $('view');
let route = { page: 'songs', key: null };
const stack = [];
let query = '';

/* --------------------------------------------------------------- helpers */
const NAV = [['songs', 'note', 'tab_songs'], ['albums', 'album', 'tab_albums'], ['artists', 'person', 'tab_artists'], ['playlists', 'playlist', 'tab_playlists'], ['folders', 'folder', 'nav_folders']];
const sortSongs = (list, mode) => {
  const by = (f, dir) => list.slice().sort((a, b) => (f(a) < f(b) ? -1 : f(a) > f(b) ? 1 : 0) * dir);
  return mode === 1 ? by((s) => lc(titleOf(s)), -1) : mode === 2 ? by((s) => s.modified, 1) : mode === 3 ? by((s) => s.modified, -1) : by((s) => lc(titleOf(s)), 1);
};
const matches = (s) => !query || lc(titleOf(s)).includes(query) || lc(artistOf(s)).includes(query) || lc(albumOf(s)).includes(query);
const albumKey = (s) => albumOf(s) + '\u0000' + (s.albumArtist || artistOf(s));
const albumName = (k) => k.split('\u0000')[0];
const byTrack = (a, b) => ((a.track % 1000) || 9999) - ((b.track % 1000) || 9999) || lc(titleOf(a)).localeCompare(lc(titleOf(b)));

function group(list, keyFn) { const m = new Map(); for (const s of list) { const k = keyFn(s); (m.get(k) || m.set(k, []).get(k)).push(s); } return m; }

export function go(r, { push = true } = {}) {
  if (push && route) stack.push(route);
  route = r; renderView();
  document.querySelectorAll('.nav-item').forEach((n) => n.classList.toggle('active', n.dataset.page === topPage(route.page)));
}
const topPage = (p) => ({ album: 'albums', artist: 'artists', playlist: 'playlists', folder: 'folders' }[p] || p);
const goTop = (page) => { stack.length = 0; go({ page, key: null }, { push: false }); };
const back = () => { const r = stack.pop(); if (r) go(r, { push: false }); };

/* ------------------------------------------------------------ song list */
function songList(items, { noAlbum = false, extra, onPlay } = {}) {
  const ROW = 56;
  const host = el('div', { class: 'vlist' });
  const sp = el('div', { class: 'vsp', style: { height: items.length * ROW + 'px' } });
  host.append(sp);
  const nodes = new Map();
  const make = (i) => {
    const s = items[i];
    const cur = player.current && player.current.id === s.id;
    const cover = coverBox(s.id);
    const n = el('div', { class: 'row' + (noAlbum ? ' cols2' : '') + (cur ? ' cur' : ''), style: { top: i * ROW + 'px' }, dataset: { i } },
      cover,
      el('div', { class: 'r-text' }, el('div', { class: 'r-title' }, titleOf(s)), el('div', { class: 'r-sub' }, artistOf(s))),
      noAlbum ? null : el('div', { class: 'r-album' }, albumOf(s)),
      el('div', { class: 'r-dur' }, fmtTime(s.durationMs)),
      el('button', { class: 'ib sm dim more', title: t('cd_more') }, ic('more', 20)));
    if (cur) cover.append(equalizerBars());
    return n;
  };
  const equalizerBars = () => el('div', { class: 'bars' + (player.isPlaying ? '' : ' paused') }, el('i'), el('i'), el('i'));
  const render = () => {
    const top = host.scrollTop, h = host.clientHeight || 700;
    const a = Math.max(0, Math.floor(top / ROW) - 8), b = Math.min(items.length - 1, Math.ceil((top + h) / ROW) + 8);
    for (const [i, n] of nodes) if (i < a || i > b) { n.remove(); nodes.delete(i); }
    for (let i = a; i <= b; i++) if (!nodes.has(i)) { const n = make(i); nodes.set(i, n); sp.append(n); }
  };
  const menuFor = (s) => [...(extra ? extra(s) : []), ...songMenuItems(s)];
  host.addEventListener('scroll', render, { passive: true });
  host.addEventListener('click', (e) => {
    const rowEl = e.target.closest('.row'); if (!rowEl) return;
    const i = +rowEl.dataset.i;
    if (e.target.closest('.more')) { menuAtButton(e.target.closest('.more'), menuFor(items[i])); return; }
    (onPlay || ((l, k) => player.playList(l, k)))(items, i);
  });
  host.addEventListener('contextmenu', (e) => { const rowEl = e.target.closest('.row'); if (!rowEl) return; e.preventDefault(); showMenu(e.clientX, e.clientY, menuFor(items[+rowEl.dataset.i])); });
  host.refreshCurrent = () => { for (const [i, n] of nodes) { const cur = player.current && player.current.id === items[i].id; n.classList.toggle('cur', !!cur); const cv = n.querySelector('.cover'); const old = cv.querySelector('.bars'); if (old) old.remove(); if (cur) cv.append(equalizerBars()); } };
  host.relayout = render;
  requestAnimationFrame(render); new ResizeObserver(render).observe(host);
  return host;
}

/* ----------------------------------------------------------------- pages */
function head(title, sub, ...actions) {
  return el('div', { class: 'page-head' }, el('div', { class: 'grow' }, el('h1', {}, title), sub ? el('div', { class: 'sub' }, sub) : null), ...actions);
}
const scanBar = () => {
  const s = player.scanning;
  if (!s) return null;
  return el('div', { class: 'scanbar', title: s.total ? t('scanning_n', s.done, s.total) : t('scanning') }, el('i', { style: { width: s.total ? (s.done / s.total * 100) + '%' : '8%' } }));
};
let currentList = null;
const setView = (...n) => view.replaceChildren(...n.filter(Boolean));

function pageSongs() {
  const all = player.visibleSongs();
  const list = sortSongs(all.filter(matches), player.prefs.sortMode);
  const sortBtn = el('button', { class: 'ib', title: t('sort_order') }, ic('sort', 22));
  sortBtn.onclick = () => menuAtButton(sortBtn, [[0, 'sort_name_asc'], [1, 'sort_name_desc'], [2, 'sort_mod_asc'], [3, 'sort_mod_desc']].map(([m, k]) => ({ label: (player.prefs.sortMode === m ? '✓  ' : '      ') + t(k), onClick: () => { player.setPref('sortMode', m); renderView(); } })));
  const refresh = el('button', { class: 'ib', title: t('st_refresh'), onclick: () => player.rescan() }, ic('refresh', 22));
  const shuffleBtn = el('button', { class: 'btn primary', onclick: () => player.shuffleAll() }, ic('shuffle', 18), t('shuffle_all'));
  setView(head(t('library'), t('n_songs', list.length), shuffleBtn, sortBtn, refresh), scanBar());
  if (!list.length) { view.append(emptyState()); return; }
  view.append(currentList = songList(list));
}
function emptyState() {
  return el('div', { class: 'empty' }, ic('note', 56), el('p', {}, query ? t('no_results') : (player.scanning ? t('scanning') : t('no_music'))),
    query || player.scanning ? null : el('button', { class: 'btn primary', onclick: () => goTop('folders') }, ic('folder', 18), t('add_folder')));
}

function pageAlbums() {
  const g = group(player.visibleSongs().filter(matches), albumKey);
  const albums = [...g.entries()].sort((a, b) => lc(albumName(a[0])).localeCompare(lc(albumName(b[0]))));
  setView(head(t('tab_albums'), t('n_albums', albums.length)), scanBar());
  if (!albums.length) { view.append(emptyState()); return; }
  const grid = el('div', { class: 'grid' }, albums.map(([k, songs]) => el('button', { class: 'card', onclick: () => go({ page: 'album', key: k }) },
    coverBox(songs[0].id), el('div', { class: 'c-title' }, albumName(k)), el('div', { class: 'c-sub' }, (songs[0].albumArtist || artistOf(songs[0])) + ' · ' + t('n_songs', songs.length)))));
  view.append(el('div', { class: 'scroll' }, grid));
}

function pageArtists() {
  const g = group(player.visibleSongs().filter(matches), artistOf);
  const artists = [...g.entries()].sort((a, b) => lc(a[0]).localeCompare(lc(b[0])));
  setView(head(t('tab_artists'), String(artists.length)), scanBar());
  if (!artists.length) { view.append(emptyState()); return; }
  view.append(el('div', { class: 'scroll' }, artists.map(([name, songs]) => el('button', { class: 'list-row', onclick: () => go({ page: 'artist', key: name }) },
    el('div', { class: 'avatar' }, (name[0] || '?').toUpperCase()), el('div', { class: 'grow r-text' }, el('div', { class: 'r-title' }, name), el('div', { class: 'r-sub' }, t('n_songs', songs.length)))))));
}

function detail({ title, sub, coverId, songs, actions = [], extra, noAlbum = false, onBack = true }) {
  const play = el('button', { class: 'btn primary', onclick: () => songs.length && player.playList(songs, 0) }, ic('play', 18), t('play'));
  const shuf = el('button', { class: 'btn', onclick: () => { if (!songs.length) return; player.shuffle = false; player.toggleShuffle(); player.playList(songs, Math.floor(Math.random() * songs.length)); } }, ic('shuffle', 18), t('shuffle'));
  setView(
    el('div', { class: 'hero' }, el('button', { class: 'ib back', title: t('cd_back'), onclick: back }, ic('back', 24)),
      coverBox(coverId, { size: 56, lazy: false }),
      el('div', { class: 'grow' }, el('h1', {}, title), el('div', { class: 'sub', style: { color: 'var(--dim)' } }, sub), el('div', { class: 'actions' }, play, shuf, ...actions))),
    scanBar());
  if (!songs.length) { view.append(el('div', { class: 'empty' }, t('playlist_empty'))); return; }
  view.append(currentList = songList(songs, { noAlbum, extra }));
}

function pageAlbum() {
  const songs = player.visibleSongs().filter((s) => albumKey(s) === route.key).sort(byTrack);
  const name = albumName(route.key);
  detail({ title: name, sub: (songs[0] ? (songs[0].albumArtist || artistOf(songs[0])) : '') + ' · ' + t('n_songs', songs.length) + (songs[0] && songs[0].year ? ' · ' + songs[0].year : ''), coverId: songs[0] && songs[0].id, songs });
}
function pageArtist() {
  const songs = sortSongs(player.visibleSongs().filter((s) => artistOf(s) === route.key), 0);
  detail({ title: route.key, sub: t('n_songs', songs.length) + ' · ' + t('n_albums', new Set(songs.map(albumKey)).size), coverId: songs[0] && songs[0].id, songs });
}

function pagePlaylists() {
  const add = el('button', { class: 'btn primary', onclick: async () => { const n = await promptDialog({ title: t('new_playlist'), placeholder: t('playlist_name') }); if (n) { await player.createPlaylist(n); } } }, ic('add', 18), t('new_playlist'));
  setView(head(t('tab_playlists'), String(player.playlists.length), add));
  const pls = player.playlists.filter((p) => !query || lc(p.name).includes(query));
  if (!pls.length) { view.append(el('div', { class: 'empty' }, ic('playlist', 56), el('p', {}, t('no_playlists')))); return; }
  view.append(el('div', { class: 'scroll' }, pls.map((p) => el('div', { class: 'list-row', style: { cursor: 'pointer' }, onclick: () => go({ page: 'playlist', key: p.id }) },
    el('div', { class: 'avatar', style: { borderRadius: '12px' } }, ic('playlist', 22)), el('div', { class: 'grow r-text' }, el('div', { class: 'r-title' }, p.name), el('div', { class: 'r-sub' }, t('n_songs', p.count))),
    el('button', { class: 'ib dim', title: t('cd_delete_playlist'), onclick: async (e) => { e.stopPropagation(); if (await confirmDialog({ title: t('cd_delete_playlist'), msg: p.name })) player.deletePlaylist(p); } }, ic('delete', 20))))));
}
async function pagePlaylist() {
  const p = player.playlists.find((x) => x.id === route.key);
  if (!p) return goTop('playlists');
  const songs = await player.playlistSongs(p);
  if (route.key !== p.id || route.page !== 'playlist') return;
  detail({ title: p.name, sub: t('n_songs', songs.length), coverId: songs[0] && songs[0].id, songs,
    extra: (s) => [{ label: t('remove_from_playlist'), icon: 'close', onClick: () => player.removeFromPlaylist(p, s) }, 'sep'],
    actions: [el('button', { class: 'btn danger', onclick: async () => { if (await confirmDialog({ title: t('cd_delete_playlist'), msg: p.name })) { await player.deletePlaylist(p); goTop('playlists'); } } }, ic('delete', 18), t('delete'))] });
}

function pageFolders() {
  const folders = player.folders || [];
  const addBtn = el('button', { class: 'btn primary', onclick: async () => { player.folders = await window.wave.lib.addFolder(); player.rescan(); renderView(); } }, ic('add', 18), t('add_folder'));
  const scanBtn = el('button', { class: 'btn', onclick: () => player.rescan() }, ic('refresh', 18), t('rescan'));
  setView(head(t('nav_folders'), t('sources_sub'), scanBtn, addBtn), scanBar());
  const src = el('div', {}, folders.length ? folders.map((f) => el('div', { class: 'folder-row' }, ic('folder', 22), el('div', { class: 'path', title: f }, f),
    el('button', { class: 'btn sm', onclick: async () => { player.folders = await window.wave.lib.removeFolder(f); await player.rescan(); renderView(); } }, t('remove')))) : [el('div', { class: 'empty', style: { padding: '14px' } }, t('no_folders'))]);
  const g = group(player.visibleSongs().filter(matches), (s) => s.folder);
  const dirs = [...g.entries()].sort((a, b) => a[0].localeCompare(b[0]));
  view.append(el('div', { class: 'scroll' }, el('div', { class: 'section' }, t('sources')), src,
    dirs.length ? el('div', { class: 'section', style: { marginTop: '14px' } }, t('drawer_folders')) : null,
    dirs.map(([dir, songs]) => el('button', { class: 'list-row', onclick: () => go({ page: 'folder', key: dir }) }, ic('folder', 22),
      el('div', { class: 'grow r-text' }, el('div', { class: 'r-title', style: { direction: 'ltr', textAlign: 'start' } }, dir.split(/[\\/]/).pop() || dir), el('div', { class: 'r-sub', style: { direction: 'ltr', textAlign: 'start' } }, dir)), el('span', { class: 'r-dur' }, String(songs.length))))));
}
function pageFolder() {
  const songs = sortSongs(player.visibleSongs().filter((s) => s.folder === route.key), player.prefs.sortMode);
  detail({ title: route.key.split(/[\\/]/).pop() || route.key, sub: route.key + ' · ' + t('n_songs', songs.length), coverId: songs[0] && songs[0].id, songs });
}

function renderView() {
  currentList = null;
  const pages = { songs: pageSongs, albums: pageAlbums, artists: pageArtists, playlists: pagePlaylists, playlist: pagePlaylist, folders: pageFolders, folder: pageFolder, album: pageAlbum, artist: pageArtist,
    settings: () => renderSettings(view, { openFolders: () => goTop('folders') }) };
  view.style.animation = 'none'; void view.offsetWidth; view.style.animation = '';
  (pages[route.page] || pageSongs)();
}

/* ------------------------------------------------------------ navigation */
function buildNav() {
  const nav = $('nav');
  nav.replaceChildren(
    ...NAV.map(([page, ico, key]) => el('button', { class: 'nav-item' + (topPage(route.page) === page ? ' active' : ''), dataset: { page }, onclick: () => goTop(page) }, ic(ico, 22), t(key))),
    el('div', { class: 'nav-foot' },
      el('div', { class: 'nav-sep' }),
      el('button', { class: 'nav-item' + (route.page === 'settings' ? ' active' : ''), dataset: { page: 'settings' }, onclick: () => goTop('settings') }, ic('settings', 22), t('settings')),
      el('button', { class: 'nav-item', onclick: () => openHelp() }, ic('help', 22), t('drawer_help'))));
}

/* ------------------------------------------------------------------ dock */
function buildDock() {
  const dock = $('dock');
  const cover = coverBox(null, { size: 26 });
  const dT = el('div', { class: 'r-title' }), dA = el('div', { class: 'r-sub' });
  const left = el('button', { class: 'd-left', title: t('open_player'), onclick: () => openPlayer() }, cover, el('div', { class: 'r-text' }, dT, dA));
  const btn = (n, title, fn, s = 22) => el('button', { class: 'ib', title, onclick: fn }, ic(n, s));
  const bShuf = btn('shuffle', t('cd_shuffle'), () => player.toggleShuffle(), 20);
  const bPrev = btn('prev', t('cd_previous'), () => player.prev(), 26);
  const bPlay = el('button', { class: 'play-btn', title: t('cd_play_pause'), onclick: () => player.toggle() });
  const bNext = btn('next', t('cd_next'), () => player.next(), 26);
  const bRep = btn('repeat', t('cd_repeat'), () => player.cycleRepeat(), 20);
  const tp = el('span', { class: 't' }), td = el('span', { class: 't' });
  const seek = el('input', { type: 'range', min: 0, max: 1000, value: 0 });
  let drag = false;
  seek.addEventListener('pointerdown', () => { drag = true; });
  seek.addEventListener('input', () => { seek.style.setProperty('--p', seek.value / 10 + '%'); if (player.durationMs) player.seek(seek.value / 1000 * player.durationMs); });
  seek.addEventListener('pointerup', () => { drag = false; });
  const mid = el('div', { class: 'd-mid' }, el('div', { class: 'd-ctrl' }, bShuf, bPrev, bPlay, bNext, bRep), el('div', { class: 'seek-row' }, tp, seek, td));
  const vIcon = el('button', { class: 'ib', title: t('volume') });
  const vol = el('input', { class: 'vol', type: 'range', min: 0, max: 100, value: Math.round(player.prefs.volume * 100), title: t('volume') });
  let lastVol = player.prefs.volume || 1;
  const setVol = (v) => { player.engine.setVolume(v); player.setPref('volume', v); vol.value = Math.round(v * 100); vol.style.setProperty('--p', vol.value + '%'); vIcon.replaceChildren(ic(v === 0 ? 'mute' : 'volume', 22)); };
  vol.addEventListener('input', () => { const v = vol.value / 100; if (v > 0) lastVol = v; setVol(v); });
  vIcon.onclick = () => setVol(player.prefs.volume > 0 ? 0 : lastVol);
  vol.addEventListener('wheel', (e) => { e.preventDefault(); setVol(clamp(player.prefs.volume + (e.deltaY < 0 ? 0.05 : -0.05), 0, 1)); }, { passive: false });
  setVol(player.prefs.volume);
  const right = el('div', { class: 'd-right' }, btn('lyrics', t('cd_lyrics'), () => openLyrics()), btn('eq', t('menu_equalizer'), () => import('./dialogs.js').then((m) => m.openEqualizer())), vIcon, vol, btn('up', t('open_player'), () => openPlayer()));
  dock.replaceChildren(left, mid, right);
  const upTrack = () => {
    const s = player.current; dock.classList.toggle('hidden', !s);
    if (!s) return; dT.textContent = titleOf(s); dA.textContent = artistOf(s); setCover(cover, s.id, false);
  };
  const upPlay = () => {
    bPlay.replaceChildren(ic(player.loading ? 'more' : player.isPlaying ? 'pause' : 'play', 28));
    bShuf.classList.toggle('on', player.shuffle); bRep.classList.toggle('on', player.repeat > 0);
    bRep.replaceChildren(ic(player.repeat === 2 ? 'repeat_one' : 'repeat', 20));
    if (currentList) currentList.refreshCurrent();
  };
  bus.on('track', () => { upTrack(); if (currentList) currentList.refreshCurrent(); });
  bus.on('playstate', upPlay);
  bus.on('tick', () => {
    tp.textContent = fmtTime(player.positionMs); td.textContent = fmtTime(player.durationMs);
    if (!drag && player.durationMs) { const v = player.positionMs / player.durationMs * 1000; seek.value = v; seek.style.setProperty('--p', v / 10 + '%'); }
  });
  upTrack(); upPlay();
}

/* -------------------------------------------------------------- shortcuts */
function bindKeys() {
  document.addEventListener('keydown', (e) => {
    const tag = (e.target.tagName || '').toLowerCase(), typing = tag === 'select' || (tag === 'input' && e.target.type !== 'range') || tag === 'textarea';
    if (e.key === 'Escape') {
      if (document.querySelector('.scrim, .menu')) return;
      if (isLyricsOpen()) closeLyrics(); else if (isPlayerOpen()) closePlayer(); else if ($('search').value) { $('search').value = ''; setQuery(''); $('search').blur(); }
      return;
    }
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'f') { e.preventDefault(); $('search').focus(); $('search').select(); return; }
    if (typing || e.ctrlKey || e.altKey || document.querySelector('.scrim')) return;
    const k = e.key.toLowerCase();
    if (k === ' ') { e.preventDefault(); player.toggle(); }
    else if (e.key === 'ArrowRight' && tag !== 'input') { e.preventDefault(); player.skip(player.prefs.seekSeconds * 1000); }
    else if (e.key === 'ArrowLeft' && tag !== 'input') { e.preventDefault(); player.skip(-player.prefs.seekSeconds * 1000); }
    else if (e.key === 'ArrowUp' && tag !== 'input') { e.preventDefault(); const v = clamp(player.prefs.volume + 0.05, 0, 1); player.engine.setVolume(v); player.setPref('volume', v); const r = document.querySelector('.vol'); if (r) { r.value = Math.round(v * 100); r.style.setProperty('--p', r.value + '%'); } }
    else if (e.key === 'ArrowDown' && tag !== 'input') { e.preventDefault(); const v = clamp(player.prefs.volume - 0.05, 0, 1); player.engine.setVolume(v); player.setPref('volume', v); const r = document.querySelector('.vol'); if (r) { r.value = Math.round(v * 100); r.style.setProperty('--p', r.value + '%'); } }
    else if (k === 'n') player.next(); else if (k === 'p') player.prev();
    else if (k === 'l') (isLyricsOpen() ? closeLyrics() : openLyrics());
    else if (k === 'a') player.markA(); else if (k === 'b') player.markB(); else if (k === 'c') player.clearLoop();
  });
}

/* ------------------------------------------------------------------ boot */
function setQuery(v) {
  query = lc(v.trim());
  $('search-clear').classList.toggle('hidden', !v);
  if (['settings'].includes(route.page)) goTop('songs'); else renderView();
}

async function main() {
  await ready;
  await player.boot();
  $('search-ico').replaceChildren(ic('search', 18));
  const clear = $('search-clear'); clear.append(ic('close', 16)); clear.onclick = () => { $('search').value = ''; setQuery(''); };
  const applyLang = () => { $('search').placeholder = t('search_hint'); buildNav(); };
  applyLang();
  $('search').addEventListener('input', (e) => setQuery(e.target.value));
  buildPlayer($('player')); buildLyrics($('lyrics')); buildDock();
  bus.on('open-lyrics', () => openLyrics());
  bus.on('nav', (r) => { if (isLyricsOpen()) closeLyrics(); if (isPlayerOpen()) closePlayer(); go(r); });
  bus.on('songs', () => { if (['songs', 'albums', 'artists', 'folders', 'album', 'artist', 'folder'].includes(route.page)) renderView(); });
  bus.on('playlists', () => { if (['playlists', 'playlist'].includes(route.page)) renderView(); });
  bus.on('scan', () => { if (['songs', 'albums', 'artists', 'folders'].includes(route.page)) { const old = view.querySelector('.scanbar'); const nb = scanBar(); if (old && nb) old.replaceWith(nb); else if (old && !nb) old.remove(); else if (!old && nb) view.children[0].after(nb); } });
  bus.on('lang', () => { applyLang(); location.reload(); });
  bindKeys();
  window.addEventListener('contextmenu', (e) => { if (!e.target.closest('.row, input')) e.preventDefault(); });
  /* audio files or folders dropped on the window (handled by the bridge) */
  const drop = $('drop'); drop.textContent = t('drop_hint');
  window.wave.lib.onDragState((s) => drop.classList.toggle('hidden', s !== 'enter'));
  window.wave.lib.onFoldersAdded(() => player.rescan());
  renderView();
}
main().catch((e) => { console.error(e); document.body.prepend(el('pre', { style: { position: 'fixed', zIndex: 999, background: '#400', color: '#fff', padding: '12px', inset: '44px 0 auto 0', userSelect: 'text' } }, 'Wave failed to start: ' + (e && e.stack || e))); });
