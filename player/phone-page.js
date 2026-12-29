// Evaluated only by the desktop player for a phone action or status poll.
// GD owns its queue, search form and transport. Nothing here accepts URLs,
// returns audio data, or exposes a Node object to page scripts.
(function phonePage(command) {
  'use strict';
  if (window !== window.top || location.origin !== 'https://music.gdstudio.org') return null;

  const rem = window.rem;
  const audio = rem?.audio?.[0];
  const library = typeof musicList === 'undefined' ? window.musicList : musicList;
  const ready = !!audio && Array.isArray(library) && !!library[1];
  const number = n => Number.isFinite(n) ? Math.max(0, n) : 0;
  const full = n => Math.min(1, number(n));
  const okay = { ok: true };
  const fail = error => ({ ok: false, error });
  const stale = '列表已变，请刷新';
  const waiting = '等待 GD 音乐台';
  const consent = '请在播放器确认提示';
  const needsDialog = () => !!document.querySelector('.layui-layer-dialog .layui-layer-btn') ||
    (!ready && !!document.querySelector('#challenge-running, #challenge-form'));
  const pending = item => item && Date.now() - item.at < 20000;
  const empty = (error, loading = false) => ({ ready, items: [], total: 0, offset: 0, loading, error });
  const current = library?.[rem?.playlist]?.item?.[rem?.playid];
  const favorites = library?.[3]?.item;
  const mode = [1, 2, 3, 4].includes(rem?.order) ? rem.order : 0;

  // Bind the heart button to the song shown when status was requested.
  // The list keys used for selecting rows are independent of this token.
  const state = window[Symbol.for('gd-radio.phone')] ??= {
    prefix: Math.random().toString(36).slice(2, 12),
    serial: 0, tracks: new Map(), sheets: new Map()
  };
  const song = ready && current ? identity(current) : '';
  if (song !== state.song) {
    state.song = song;
    state.token = song ? state.prefix + '.' + (++state.serial).toString(36) : '';
  }

  // Match GD's addDelFav comparison, including numeric IDs restored as strings.
  function containsSong(items) {
    return !!current && current.id != null && !!current.source && Array.isArray(items) &&
      items.some(item => item && item.id == current.id && item.source == current.source);
  }

  if (command?.op === 'status') {
    const level = window.volume_bar?.percent ?? audio?.volume ?? 1;
    return {
      ready, prompt: needsDialog(), mode, favorite: containsSong(favorites), token: state.token,
      position: number(audio?.currentTime), duration: number(audio?.duration),
      volume: Math.round(full(level) * 100),
      playing: ready && !!current && !audio.paused && !audio.ended && !audio.error
    };
  }
  if (!ready) return command?.op === 'list' ? empty(waiting, true) : fail(waiting);

  function favorite() {
    if (needsDialog()) return fail(consent);
    if (!current || !state.token) return fail('请先选择歌曲');
    if (command.token !== state.token) return fail('歌曲已切换，请重试');
    if (!Array.isArray(favorites)) return fail('收藏夹未就绪');
    // Calling GD again on an existing entry would ask to remove it.
    if (containsSong(favorites)) return okay;
    if (favorites.length >= 1000) return fail('收藏夹已满');
    if (typeof window.addDelFav !== 'function' || current.id == null || !current.source)
      return fail('当前无法收藏');
    const before = favorites.length;
    try {
      window.addDelFav(current);
      if (!containsSong(favorites)) return fail('当前无法收藏');
      if (typeof window.playerReaddata !== 'function' || containsSong(window.playerReaddata('fav')))
        return okay;
    } catch { /* GD appends in memory before attempting its storage write. */ }
    if (favorites.length === before + 1 && favorites[before] === current) favorites.pop();
    return fail('收藏保存失败');
  }

  function cycleMode() {
    if (needsDialog()) return fail(consent);
    if (!mode || typeof window.playerSavedata !== 'function') return fail('模式暂不可用');
    // GD's generic toggle can open a separate recommendation opt-in.
    // Limit this control to the three standard modes already supported by GD.
    const next = mode === 1 ? 2 : mode === 2 ? 3 : 1;
    try {
      window.playerSavedata('order', next);
      if (typeof window.playerReaddata === 'function' && window.playerReaddata('order') !== next)
        return fail('模式保存失败');
    } catch { return fail('模式保存失败'); }
    rem.order = next;
    const button = document.querySelector('.btn-order');
    if (button) {
      button.className = 'player-btn btn-order btn-order-' + ['', 'single', 'list', 'random'][next];
      button.title = ['', '单曲循环', '列表循环', '随机播放'][next];
    }
    return {ok:true, notice:['', '单曲循环', '列表循环', '随机播放'][next]};
  }

  function text(value) {
    if (Array.isArray(value)) value = value.join(' / ');
    if (typeof value !== 'string') return '';
    const plain = value.slice(0, 1024).replace(/<[^>]*>/g, '')
      .replace(/&(?:amp|quot|lt|gt|nbsp|#39);/g, entity => ({
        '&amp;': '&', '&quot;': '"', '&lt;': '<', '&gt;': '>', '&nbsp;': ' ', '&#39;': "'"
      })[entity])
      .replace(/[\s\x00-\x1f\x7f-\x9f\u200b-\u200f\u202a-\u202e\u2066-\u2069]+/gu, ' ').trim();
    return /(?:https?:\/\/|\b(?:data|blob|javascript|file):)/i.test(plain)
      ? '' : Array.from(plain).slice(0, 100).join('');
  }

  function identity(item) {
    return JSON.stringify([item?.source, item?.id, item?.name, item?.artist]);
  }

  function rows(entries, slot, start) {
    const sheets = slot === null;
    const old = sheets ? state.sheets : state.tracks;
    const keys = new Map();
    const total = Math.max(0, entries.length - start);
    const requested = Number.isSafeInteger(command.offset) ? Math.max(0, command.offset) : 0;
    const offset = Math.min(requested, Math.max(0, Math.floor((total - 1) / 5) * 5));
    const items = [];
    const activeTrack = identity(current);
    for (let i = offset + start; i < Math.min(entries.length, offset + start + 5); i++) {
      const item = entries[i];
      if (!item) return empty(stale);
      const id = identity(item);
      const previous = Array.from(old).find(([, row]) =>
        row.slot === slot && row.index === i && row.item === item && row.id === id);
      const key = previous?.[0] ?? state.prefix + '-' + (++state.serial).toString(36);
      keys.set(key, { slot, index: i, item, id });
      const title = text(item.name) || (sheets ? (i === 3 ? '我的收藏' : '未命名歌单') : '未命名歌曲');
      const artist = sheets ? (item.item?.length ? item.item.length + ' 首' : '') : text(item.artist);
      const active = sheets ? rem.playlist === i :
        (slot === rem.playlist || slot === 1) ? rem.playid === i && id === activeTrack :
        !!current && id === activeTrack;
      items.push({ title, artist, key, active });
    }
    if (sheets) {
      state.sheets = keys;
      state.tracks.clear();
      state.opening = null;
    } else state.tracks = keys;
    return { ready, items, total, offset, loading: false };
  }

  function list() {
    const kind = command.kind;
    if (kind === 'playlists') return rows(library, null, 3);
    let slot = new Map([['queue', 1], ['history', 2], ['favorites', 3], ['results', 0]]).get(kind);
    if (kind === 'songs') {
      const sheet = state.sheets.get(command.key);
      if (!sheet || library[sheet.index] !== sheet.item) return empty(stale);
      slot = sheet.index;
    }
    const source = library[slot];
    if (slot === undefined || !source) return empty('找不到歌单');
    const tracks = Array.isArray(source.item) ? source.item : [];

    if (kind === 'results' && state.search) {
      if (rem.wd !== state.search.query) return empty(stale);
      if (tracks.length) state.search = null;
      else if (needsDialog()) return empty(consent, true);
      else if (rem.dislist === 0 && document.querySelector('#list-foot')?.textContent?.includes('全都加载完了')) {
        state.search = null;
        return empty('暂无结果，请重试');
      }
      else if (pending(state.search)) return empty('', true);
      else return empty('暂无结果，请重试');
    }
    if (source.isloading === true) return empty('', true);
    // GD fetches imported playlists lazily when their tile is clicked.
    if (kind === 'songs' && source.creatorID && !tracks.length) {
      if (state.opening?.key !== command.key) {
        const tile = document.querySelector('#sheet .sheet-item[data-no="' + slot + '"] .sheet-name');
        if (!tile || (window.mkPlayer?.autoplay && rem.playlist === undefined)) {
          return empty('请在播放器打开歌单');
        }
        state.opening = { key: command.key, at: Date.now() };
        tile.click();
      }
      if (needsDialog()) return empty(consent, true);
      return pending(state.opening) ? empty('', true) : empty('暂无歌曲，请重试');
    }
    state.opening = null;
    return rows(tracks, slot, 0);
  }

  function choose(slot, index) {
    if (!library[slot]?.item?.[index] || typeof window.listClick !== 'function') {
      return fail('请先选择歌曲');
    }
    // GD's listClick copies the chosen list to the queue before starting it.
    // Calling loadList here would also redraw the desktop and may auto-play.
    const displayed = rem.dislist;
    try {
      rem.dislist = slot;
      window.listClick(index);
    } finally {
      rem.dislist = displayed;
    }
    return okay;
  }

  function search() {
    const query = typeof command.query === 'string' ? command.query.trim() : '';
    // The site treats its all-caps service name as a settings command.
    if (!query || query === 'GDSTUDIO' || query.length > 128 || /[\x00-\x1f<>]|:\/\//.test(query)) {
      return fail('请输歌名或歌手');
    }
    if (needsDialog()) return fail(consent);
    if (typeof window.searchBox !== 'function' || typeof window.searchSubmit !== 'function') {
      return fail('网页搜索未就绪');
    }
    if (pending(state.search) && !library[0]?.item?.length) return fail('请等待当前搜索');
    window.searchBox();
    const input = document.querySelector('#search-wd');
    const type = document.querySelector('#music-type select');
    if (!input || !type) return fail('网页搜索未就绪');
    input.value = query;
    type.value = 'track';
    // Preserve GD's selected provider, site prompts and consent handling.
    window.searchSubmit();
    if (rem.wd !== query) return fail('搜索未提交');
    state.tracks.clear();
    state.search = { query, at: Date.now() };
    return okay;
  }

  try {
    switch (command?.op) {
      case 'favorite': {
        const result = favorite();
        return result.ok ? {ok:true, notice:'已加入我的收藏'} : result;
      }
      case 'mode': return cycleMode();
      case 'list': return list();
      case 'search': return search();
      case 'select': {
        const row = state.tracks.get(command.key);
        if (!row) return fail(stale);
        const item = library[row.slot]?.item?.[row.index];
        if (item !== row.item || identity(item) !== row.id) return fail(stale);
        return choose(row.slot, row.index);
      }
      case 'play':
        if (!current || !(audio.currentSrc || audio.src || audio.srcObject)) {
          return choose(1, current ? rem.playid : 0);
        }
        if (!audio.paused && !audio.ended) return okay;
        return Promise.resolve(audio.play()).then(() => okay, () => fail('请检查播放器'));
      case 'pause':
        if (!audio.paused) audio.pause();
        return okay;
      case 'prev':
      case 'next': {
        if (!current || !library[1].item?.length) return fail('请先选择歌曲');
        const fn = command.op === 'next' ? window.nextMusic : window.prevMusic;
        if (typeof fn !== 'function') return fail('切歌暂不可用');
        fn();
        return okay;
      }
      case 'seek': {
        if (!number(audio.duration) || !Number.isFinite(command.value)) return fail('无法调整进度');
        const fraction = full(command.value / audio.duration);
        if (typeof window.mBcallback === 'function') window.mBcallback(fraction);
        else audio.currentTime = fraction * audio.duration;
        window.music_bar?.goto?.(fraction);
        return okay;
      }
      case 'volume': {
        if (!Number.isFinite(command.value)) return fail('音量无效');
        const level = full(command.value / 100);
        if (typeof window.vBcallback === 'function') window.vBcallback(level);
        else audio.volume = level;
        window.volume_bar?.goto?.(level);
        return okay;
      }
      default: return fail('操作不可用');
    }
  } catch {
    return command?.op === 'list' ? empty('歌单读取失败') : fail('请检查播放器');
  }
})
