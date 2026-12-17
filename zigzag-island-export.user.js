// ==UserScript==
// @name         zig~zag island YouTube export
// @namespace    karomm
// @version      1.1.0
// @description  Exports a zig-zag.fm island as YouTube links (.txt) or opens it in YouTube Music.
// @match        https://zig-zag.fm/*
// @match        https://www.zig-zag.fm/*
// @grant        unsafeWindow
// @grant        GM_xmlhttpRequest
// @connect      www.youtube.com
// @run-at       document-start
// @noframes
// ==/UserScript==

(() => {
  'use strict';
  const PAGE = 24;

  const pageFetch = unsafeWindow.fetch;
  const realFetch = pageFetch.bind(unsafeWindow);
  let seen = { headers: {}, credentials: 'same-origin', sort: null, id: null };
  let busy = false;

  unsafeWindow.fetch = function (input, init) {
    try {
      const url = new URL(input?.url ?? input, location.href);
      if (url.origin === location.origin && url.pathname.startsWith('/api/v2/playlists/')) {
        seen.headers = Object.fromEntries(new Headers(init?.headers ?? input?.headers));
        seen.credentials = init?.credentials ?? input?.credentials ?? 'same-origin';
        const id = url.pathname.match(/\/playlists\/(\d+)$/)?.[1];
        if (id) { seen.id = id; seen.sort = url.searchParams.get('sort'); }
      }
    } catch (e) {}
    return pageFetch.apply(unsafeWindow, arguments);
  };

  const islandId = () => location.pathname.match(/^\/playlist\/(\d+)/)?.[1];

  async function loadIsland(id, progress) {
    const items = new Map();
    let name = 'island', total = Infinity;
    for (let offset = 0; offset < total; offset += PAGE) {
      const query = new URLSearchParams({ limit: PAGE, offset });
      if (seen.id === id && seen.sort) query.set('sort', seen.sort);
      const res = await realFetch(`/api/v2/playlists/${id}?${query}`,
        { headers: seen.headers, credentials: seen.credentials });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = await res.json();
      const before = items.size;
      for (const item of data.tracks) items.set(item.playlist_track_id, item);
      name = data.name;
      total = data.total_tracks;
      progress(`Loading ${items.size}/${total}…`);
      if (items.size === before) break;
    }
    const tracks = [...items.values()].map(({ release_track: release }) => {
      const track = release.tracks.find(t => t.id === release.chosen_track_id);
      const url = track?.youtube_url || (track?.video_id && `https://www.youtube.com/watch?v=${track.video_id}`);
      return {
        title: `${[release.main_artist].flat().join(', ')} - ${track?.track_name ?? release.release_name}`,
        url,
        videoId: track?.video_id || url?.match(/(?:v=|youtu\.be\/|shorts\/|embed\/)([\w-]{11})/)?.[1],
        broken: Boolean(track?.video_error),
      };
    });
    return { name, total, tracks };
  }

  function toText({ tracks, total }) {
    const links = tracks.filter(t => t.url).map(t => t.url);
    const notes = [
      ...tracks.filter(t => !t.url).map(t => `# no YouTube link: ${t.title}`),
      ...tracks.filter(t => t.url && t.broken).map(t => `# video flagged as broken: ${t.title} (${t.url})`),
    ];
    if (tracks.length < total) notes.push(`# only ${tracks.length} of ${total} tracks could be loaded`);
    return { text: [...links, ...(notes.length ? ['', ...notes] : [])].join('\n') + '\n', count: links.length };
  }

  const INK = '#dbe6ec', RULE = '#26323a', TRACK = '#4a5f6b', BG = '#0a1016', THUMB = '#2f3e48';
  const CSS = `
    #zz-export, #zz-export * { border-radius:0 !important; box-shadow:none !important; box-sizing:border-box; }
    #zz-export { position:fixed; top:50%; left:50%; transform:translate(-50%,-50%); z-index:2147483647;
      width:min(420px,92vw); max-height:80vh; display:flex; flex-direction:column; padding:12px;
      background:${BG}; border:2px solid ${RULE}; color:${INK}; line-height:1.4; pointer-events:auto; }
    #zz-export .zz-head { display:flex; justify-content:space-between; align-items:flex-start; gap:12px; }
    #zz-export .zz-title { font-size:10px; letter-spacing:.08em; text-transform:uppercase; opacity:.55; }
    #zz-export .zz-rule { flex:0 0 2px; height:2px; background:${RULE}; margin:8px 0; }
    #zz-export .zz-body { overflow-y:auto; min-height:0; }
    #zz-export .zz-row { display:flex; gap:6px; margin-top:8px; }
    #zz-export button, #zz-export a.zz-btn { font:inherit; color:inherit; background:#121a21; border:2px solid #3a4a55;
      padding:3px 8px; cursor:pointer; text-decoration:none; text-align:center; }
    #zz-export button:hover, #zz-export a.zz-btn:hover { border-color:${TRACK}; }
    #zz-export a.zz-btn { display:block; margin-bottom:6px; }
    #zz-export button.zz-x { background:transparent; border:0; padding:0 2px; line-height:1; }
    #zz-export textarea { display:block; width:100%; height:240px; resize:vertical; margin:0; padding:6px;
      background:#121a21; border:2px solid #3a4a55; color:inherit; font:11px/1.5 ui-monospace,Menlo,Consolas,monospace;
      white-space:pre; }
    #zz-export .zz-note { font-size:11px; opacity:.6; margin-top:8px; }
    #zz-export ::-webkit-scrollbar { width:6px; height:6px; }
    #zz-export ::-webkit-scrollbar-track, #zz-export ::-webkit-scrollbar-corner { background:${BG}; }
    #zz-export ::-webkit-scrollbar-thumb { background:${THUMB}; }
    #zz-export ::-webkit-scrollbar-thumb:hover { background:${TRACK}; }
  `;

  function el(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
  }

  function openModal(heading) {
    document.getElementById('zz-export')?.remove();
    const panel = el('div');
    panel.id = 'zz-export';
    panel.setAttribute('role', 'dialog');
    panel.setAttribute('aria-label', heading);
    const site = getComputedStyle(document.querySelector('header') ?? document.body);
    for (const property of ['fontFamily', 'fontSize', 'letterSpacing']) panel.style[property] = site[property];
    const head = el('div', 'zz-head');
    const title = el('div', 'zz-title', heading);
    const close = el('button', 'zz-x', '✕');
    close.title = 'Close';
    close.setAttribute('aria-label', 'Close');
    close.onclick = () => panel.remove();
    head.append(title, close);
    const body = el('div', 'zz-body');
    panel.append(el('style', '', CSS), head, el('div', 'zz-rule'), body);
    for (const type of ['keydown', 'keyup', 'pointerdown', 'mousedown', 'wheel', 'click']) {
      panel.addEventListener(type, e => {
        if (e.key === 'Escape') panel.remove();
        e.stopPropagation();
      });
    }
    document.body.append(panel);
    return {
      status: text => body.replaceChildren(el('div', '', text)),
      show: (...nodes) => body.replaceChildren(...nodes),
    };
  }

  function download(filename, text) {
    const link = document.createElement('a');
    link.href = URL.createObjectURL(new Blob([text], { type: 'text/plain;charset=utf-8' }));
    link.download = filename;
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 1000);
  }

  async function exportText(id, modal) {
    const island = await loadIsland(id, modal.status);
    const { text, count } = toText(island);
    const name = island.name.replace(/[^\p{L}\p{N} ._-]+/gu, ' ').trim() || 'island';
    const area = el('textarea');
    area.readOnly = true;
    area.value = text;
    const save = el('button', '', 'Download .txt');
    save.onclick = () => download(`${name} - youtube.txt`, text);
    const copy = el('button', '', 'Copy');
    copy.onclick = async () => {
      try { await navigator.clipboard.writeText(text); copy.textContent = 'Copied'; }
      catch (e) { area.select(); copy.textContent = 'Press Ctrl+C'; }
    };
    const row = el('div', 'zz-row');
    row.append(save, copy);
    modal.show(el('div', 'zz-note', `${island.name}: ${count}/${island.total} links`), area, row);
  }

  function musicUrl(youtubeUrl) {
    return new Promise(resolve => {
      GM_xmlhttpRequest({
        method: 'GET',
        url: youtubeUrl,
        timeout: 15000,
        onload: res => {
          const list = res.finalUrl?.match(/[?&]list=([\w-]+)/)?.[1];
          const video = res.finalUrl?.match(/[?&]v=([\w-]{11})/)?.[1];
          resolve(list && video ? `https://music.youtube.com/watch?v=${video}&list=${list}` : null);
        },
        onerror: () => resolve(null),
        ontimeout: () => resolve(null),
      });
    });
  }

  async function openPlaylist(id, modal) {
    const island = await loadIsland(id, modal.status);
    const videos = [...new Set(island.tracks
      .filter(t => !t.broken && /^[\w-]{11}$/.test(t.videoId ?? ''))
      .map(t => t.videoId))];
    if (!videos.length) return modal.status('No videos to open');
    const nodes = [el('div', '', `${island.name}: ${videos.length}/${island.total} videos`), el('div', 'zz-rule')];
    for (let i = 0; i < videos.length; i += 50) {
      const part = videos.slice(i, i + 50);
      modal.status(`Preparing playlist ${i / 50 + 1}/${Math.ceil(videos.length / 50)}…`);
      const fallback = `https://www.youtube.com/watch_videos?video_ids=${part.join(',')}`;
      const music = await musicUrl(fallback);
      const link = el('a', 'zz-btn', `▶ Open on ${music ? 'YouTube Music' : 'YouTube'} (${i + 1}–${i + part.length})`);
      link.href = music ?? fallback;
      link.target = '_blank';
      link.rel = 'noopener noreferrer';
      nodes.push(link);
    }
    nodes.push(el('div', 'zz-note', 'Temporary playlists, 50 tracks max each. In YouTube Music, sign in and click Save to keep them.'));
    modal.show(...nodes);
  }

  async function run(action) {
    const id = islandId();
    const modal = openModal(action === exportText ? 'YouTube links' : 'YouTube playlist');
    if (!id) return modal.status('Open an island page first');
    if (busy) return modal.status('An export is already running');
    busy = true;
    try {
      modal.status('Loading…');
      await action(id, modal);
    } catch (e) {
      console.log('[island export]', e);
      modal.status(`Export failed: ${e.message}. Reload the page and try again.`);
    }
    busy = false;
  }

  const ACTIONS = [
    { testid: 'zz-export-youtube', label: 'Export YouTube links (.txt)', action: exportText },
    { testid: 'zz-export-playlist', label: 'Open as YouTube playlist', action: openPlaylist },
  ];
  const OURS = ACTIONS.map(a => `[data-testid="${a.testid}"]`).join();
  const CLICKABLE = 'button, a, li, [role^="menuitem"], [tabindex]';
  const isModel = el => /^\s*export\b.{0,12}\btxt\b/i.test(el.textContent) && el.textContent.trim().length < 40;

  function setLabel(button, text) {
    [...button.childNodes].filter(n => n.nodeType === 3 || !n.querySelector?.('img')).forEach(n => n.remove());
    button.append(text);
  }

  function addItems() {
    const matches = [...document.querySelectorAll(CLICKABLE)].filter(el => !el.closest(OURS) && isModel(el));
    for (const model of matches.filter(el => !matches.some(o => o !== el && el.contains(o)))) {
      let row = model;
      while (row.parentElement && row.parentElement.children.length === 1 &&
             row.parentElement.textContent.trim() === model.textContent.trim()) row = row.parentElement;
      if (row.parentElement.querySelector(OURS)) continue;
      let after = row;
      for (const { testid, label, action } of ACTIONS) {
        const copy = row.cloneNode(true);
        const button = row === model ? copy : copy.querySelector(model.tagName);
        button.dataset.testid = testid;
        button.removeAttribute('id');
        button.removeAttribute('href');
        button.disabled = false;
        setLabel(button, label);
        button.addEventListener('click', e => { e.preventDefault(); e.stopPropagation(); run(action); });
        after.after(copy);
        after = copy;
      }
    }
  }

  window.addEventListener('keydown', e => {
    if (!e.altKey || e.code !== 'KeyE') return;
    e.preventDefault();
    run(exportText);
  }, true);

  let queued = false;
  new MutationObserver(() => {
    if (queued) return;
    queued = true;
    setTimeout(() => { queued = false; if (document.body) addItems(); }, 50);
  }).observe(document, { childList: true, subtree: true });
  if (document.body) addItems();
})();
