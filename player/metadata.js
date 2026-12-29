// Evaluated in the dedicated GD page. Keep the bridge one-way: no IPC or Node
// objects are exposed to the site. Only the snapshot at the end leaves the page.
(() => {
  'use strict';
  if (location.origin !== 'https://music.gdstudio.org' || window.top !== window) return null;

  const state = window[Symbol.for('gd-radio.snapshot')] ??= {};
  const rem = window.rem ?? {};
  const audio = rem.audio?.[0] ?? document.querySelector('body > audio');
  const library = typeof musicList !== "undefined" ? musicList : window.musicList;
  const track = library?.[rem.playlist]?.item?.[rem.playid];
  const config = window.mkPlayer;
  const session = navigator.mediaSession;
  const selected = () => audio && (audio.currentSrc || audio.src || audio.srcObject);

  // These GD switches publish lyrics to SMTC and a separate legacy socket.
  // Neither is required to read GD's LRC. Leave saved preferences untouched.
  if (config) {
    config.lyrictitle = false;
    config.desktoplyrics = false;
  }
  const legacy = window.dlsocket;
  if (legacy?.readyState <= 1 && /^ws:\/\/127\.0\.0\.1:8616\/?$/.test(legacy.url)) {
    try { legacy.close(); } catch {}
  }

  function clean(value) {
    if (Array.isArray(value)) value = value.join(' / ');
    if (typeof value !== 'string' && typeof value !== 'number') return '';
    const plain = String(value).slice(0, 2048)
      .replace(/<\/?(?:br|b|i|u|em|strong|span|font|div|p|a)\b[^>]*>/gi, ' ')
      .replace(/&(amp|lt|gt|quot|apos|nbsp|#\d+|#x[\da-f]+);/gi, (_, code) => {
        if (code[0] !== '#') return ({
          amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' '
        })[code.toLowerCase()];
        const n = Number('0' + code.slice(1));
        return n <= 0x10ffff && !(n >= 0xd800 && n <= 0xdfff) ? String.fromCodePoint(n) : '';
      })
      .replace(/[\s\x00-\x1f\x7f-\x9f\u200b-\u200f\u202a-\u202e\u2066-\u2069]+/gu, ' ').trim();
    if (/(?:https?:\/\/|\b(?:data|blob|javascript|file):|\bwww\.)/i.test(plain)) return '';
    return Array.from(plain).slice(0, 120).join('');
  }

  // Never infer the song from document.title, highlighted text or SMTC.
  const title = clean(track?.name);
  const artist = clean(track?.artist);
  const album = clean(track?.album);
  const trackKey = title ? JSON.stringify([clean(track.source), clean(track.id), title, artist]) : '';
  const delay = typeof gdDelayMs === 'number' ? gdDelayMs : 0;
  const position = Number.isFinite(audio?.currentTime) ? Math.max(0, audio.currentTime) : 0;
  const playing = !!(title && selected() && !audio.paused && !audio.ended && !audio.error);

  if (title) {
    const label = artist ? title + ' - ' + artist : title;
    if (document.title !== label) document.title = label;
    try {
      if (session && !session.metadata) session.metadata = new MediaMetadata({ title, artist, album });
      const tags = session?.metadata;
      if (tags) {
        if (tags.title !== title) tags.title = title;
        if (tags.artist !== artist) tags.artist = artist;
        if (tags.album !== album) tags.album = album;
      }
    } catch { /* Missing Media Session should not disable the HUD. */ }
  }
  // GD binds both actions to a toggle. Duplicate play or pause messages must
  // be harmless. Keep GD's previous/next/seek handlers and song selection.
  if (title && session?.setActionHandler && audio && state.bound !== audio) {
    try {
      session.setActionHandler('play', () => {
        if (selected() && audio.paused && !audio.ended && !audio.error) audio.play().catch(() => {});
      });
      session.setActionHandler('pause', () => {
        if (!audio.paused) audio.pause();
      });
      state.bound = audio;
    } catch {}
  }

  // GD reuses one element across providers. A MediaElementSource would capture
  // that element permanently and silence later non-CORS tracks. Only insert a
  // stage if GD already routes this element through its own Web Audio graph.
  // A fresh GD profile defaults to 100%. Never overwrite the volume slider,
  // the player's fade envelope, or the system mixer.
  function boostDb() {
    const ctx = window.audioContext;
    const source = window.audioSource;
    if (!audio || ctx?.state !== 'running' || source?.mediaElement !== audio) return 0;
    const tail = window.filterNodes?.at(-1) ?? window.preampGainNode ?? source;
    if (state.stage?.tail === tail) return 4;
    let gain, limiter;
    try {
      gain = ctx.createGain();
      limiter = ctx.createDynamicsCompressor();
      gain.gain.value = 10 ** (4 / 20);
      limiter.threshold.value = -2;
      limiter.knee.value = 1;
      limiter.ratio.value = 20;
      limiter.attack.value = 0.003;
      limiter.release.value = 0.15;
      gain.connect(limiter);
      limiter.connect(ctx.destination);
      tail.connect(gain);
      // Disconnect only the direct route, and only after the new path works.
      tail.disconnect(ctx.destination);
    } catch {
      try { if (gain) tail.disconnect(gain); } catch {}
      try { limiter?.disconnect(); } catch {}
      return 0;
    }
    // GD recreates the terminal filters when the EQ preset changes.
    try { state.stage?.limiter.disconnect(); } catch {}
    state.stage = { tail, limiter };
    return 4;
  }

  function coverUrl(value) {
    if (typeof value !== 'string' || !value || value.length > 4096) return '';
    try {
      const url = new URL(value, location.href);
      if (url.protocol !== 'https:' || url.username || url.password ||
          /\/images\/player_cover\.png$/i.test(url.pathname)) return '';
      return url.href;
    } catch { return ''; }
  }

  const image = document.querySelector('#music-cover');
  const art = coverUrl(image?.getAttribute?.('src') || image?.currentSrc || image?.src);
  const row = document.querySelector('#lyric li.lrc-item.lplaying');
  // playList changes the song first, then asynchronously replaces the old
  // LRC, highlighted row and cover. Do not show the previous track meanwhile.
  if (state.current && state.current.key !== trackKey) state.stale = state.current;
  state.current = { key: trackKey, art, row, map: rem.lyric, raw: rem.lyric_raw,
                    tmap: rem.tlyric, traw: rem.tlyric_raw };
  const stale = state.stale;
  const cover = title ? coverUrl(track.pic) || (art !== stale?.art ? art : '') : '';

  // GD's parsed dictionary rounds all times down to whole seconds. Prefer
  // the player's raw LRC for sub-second cues, including repeated timestamps.
  function timeline(raw, map) {
    const times = new Map();
    if (typeof raw === 'string' && raw.length > 0 && raw.length <= 524288) {
      try { raw = decodeURIComponent(raw); } catch {
        // GD can encode individual rows. One literal percent character
        // should not prevent decoding all the other rows.
        raw = raw.split('\n').map(line => {
          try { return decodeURIComponent(line); } catch { return line; }
        }).join('\n');
      }
      const offset = Number(raw.match(/\[offset:([+-]?\d+)\]/i)?.[1] || 0);
      for (let line of raw.split(/\r\n?|\n/)) {
        const stamps = [];
        line = line.replace(/\[(\d{1,3}):(\d{1,2})(?:[.:](\d{1,3}))?\]/g,
          (_, min, sec, fraction = '') => {
            stamps.push(min * 60000 + sec * 1000 + Number(fraction.padEnd(3, '0')) - offset);
            return '';
          });
        if (!stamps.length) continue;
        const text = clean(line.replace(/<\d{1,3}:\d{1,2}[.:]\d{1,3}>/g, ''));
        for (const t of stamps) times.set(t, text);
      }
    }
    if (!times.size && map) {
      for (const [key, value] of Object.entries(map)) {
        if (/^\d+(?:\.\d+)?$/.test(key)) times.set(Math.round(Number(key) * 1000), clean(value));
      }
    }
    return [...times].sort((a, b) => a[0] - b[0]);
  }

  function domPair(el) {
    const parts = ['', ''];
    let i = 0;
    for (const child of el?.childNodes ?? []) {
      if (child.nodeName === 'BR') {
        if (++i > 1) break;
      } else if (child.nodeType === 1 || child.nodeType === 3) parts[i] += child.textContent;
    }
    return parts.map(clean);
  }

  function captions() {
    if (!title) return ['', '', ''];
    const { map, raw, tmap, traw } = state.current;
    const last = state.cache;
    if (!last || last.key !== trackKey || last.map !== map || last.raw !== raw ||
        last.tmap !== tmap || last.traw !== traw) {
      // GD clears rem.lyric to {} while the old raw strings can linger.
      const fresh = map !== stale?.map && map && Object.keys(map).length;
      const lyrics = timeline(raw !== stale?.raw ? raw : '', fresh ? map : null);
      const translated = timeline(traw !== stale?.traw ? traw : '', tmap !== stale?.tmap ? tmap : null);
      // Pair by cue, never carry a previous translation across an untranslated line.
      const byTime = new Map(translated);
      const second = t => Math.floor(t / 1000);
      const bySecond = new Map(translated.map(([t, text]) => [second(t), text]));
      const cues = lyrics.map(([t, text], i) => {
        // Multiple sub-second lines can share a GD dictionary key. Only
        // apply the rounded translation when it identifies a unique row.
        const unique = second(lyrics[i - 1]?.[0]) !== second(t) &&
                       second(lyrics[i + 1]?.[0]) !== second(t);
        const sub = byTime.get(t) ?? (unique ? bySecond.get(second(t)) : '');
        return [t, text, sub ?? ''];
      });
      state.cache = { key: trackKey, map, raw, tmap, traw, cues };
    }
    const { cues } = state.cache;
    if (!cues.length) {
      if (!row || row === stale?.row) return ['', '', ''];
      const sibling = row.nextElementSibling;
      return [...domPair(row), sibling?.classList.contains('lrc-item') ? domPair(sibling)[0] : ''];
    }
    // Search from the actual playback clock on each tick, including seeks.
    let low = 0, high = cues.length;
    while (low < high) {
      const mid = (low + high) >>> 1;
      if (cues[mid][0] <= position * 1000 - delay) low = mid + 1;
      else high = mid;
    }
    // A first line (or first after a gap) skips the usual 100 ms fade-out.
    // A transition into a gap reaches half opacity after 100 ms instead of
    // 180 ms. Keep these midpoints aligned with the same mixer clock.
    if (delay > 0 && low) {
      const [at, text] = cues[low - 1];
      const extra = !text ? 80 : !cues[low - 2]?.[1] ? 100 : 0;
      if (position * 1000 - delay < at + extra) --low;
    }
    const current = cues[low - 1];
    if (!current?.[1]) return ['', '', ''];
    const [, line, sub] = current;
    return [line, sub === line ? '' : sub, cues[low]?.[1] ?? ''];
  }

  const [original, translation, next] = captions();
  return { title, artist, album, original, translation, next, playing, cover,
           trackKey, position, boost: boostDb() };
})()
