// Wrap the fixed GD phone adapter in the same top-level page. Only a queue
// identity and whole seconds persist in GD Radio's isolated site storage.
(function resumePage(command, run) {
  'use strict';
  if (window !== window.top || location.origin !== 'https://music.gdstudio.org') return null;

  const { op } = command;
  const rem = window.rem;
  const audio = rem?.audio?.[0];
  const library = typeof musicList === 'undefined' ? window.musicList : musicList;
  const queue = library?.[1]?.item;
  const unavailable = { ok: false, error: '暂无可续播的歌曲' };
  if (!audio || !Array.isArray(queue)) {
    if (op === 'resume') return unavailable;
    if (op === 'status') return { ...run(command), resumeAt: 0 };
    return run(command);
  }

  const key = 'gd-radio.resume.v1';
  const slot = Symbol.for('gd-radio.resume');
  const current = () => library[rem.playlist]?.item?.[rem.playid];
  const hasId = item => typeof item?.id === 'string' || Number.isSafeInteger(item?.id);
  const matches = (item, saved) => hasId(item) && !!saved &&
    item.source === saved.source && String(item.id) === saved.id;
  const valid = record => typeof record?.source === 'string' && /^[\w-]{1,32}$/.test(record.source) &&
    typeof record.id === 'string' && /^[\w.-]{1,128}$/.test(record.id) &&
    Number.isSafeInteger(record.index) && record.index >= 0 &&
    Number.isSafeInteger(record.seconds) && record.seconds >= 2 && record.seconds <= 604800;

  const fresh = window[slot]?.audio !== audio;
  const state = fresh ? (window[slot] = { audio }) : window[slot];
  const active = () => window[slot] === state && window.rem?.audio?.[0] === audio;

  function store(record) {
    const value = record ? JSON.stringify(record) : null;
    if (state.last === value) return;
    try {
      if (value) window.localStorage.setItem(key, value);
      else window.localStorage.removeItem(key);
      state.last = value;
    } catch { /* Private storage may be disabled or full. */ }
  }

  function offer(status) {
    // GD's recommendation mode can replace the selected song during listClick.
    if (!status?.ready || status.prompt || rem.order === 4 || state.used || !audio.paused ||
        rem.playlist != null || rem.playid != null || typeof window.listClick !== 'function') return null;
    try {
      const raw = window.localStorage.getItem(key);
      if (!raw || raw.length > 512) return null;
      const record = JSON.parse(raw);
      if (!valid(record)) return null;
      if (!matches(queue[record.index], record)) {
        record.index = queue.findIndex(item => matches(item, record));
      }
      return record.index >= 0 ? record : null;
    } catch { return null; }
  }

  function restore() {
    const pending = state.pending;
    if (!pending || !active()) return;
    const { record, until } = pending;
    if (Date.now() > until || !matches(current(), record) || audio.error || audio.ended) {
      state.pending = null;
      return;
    }
    // GD resets the clock to zero in its own loadeddata handler.
    if (rem.onLoadedData || !(audio.readyState >= 2) || !audio.currentSrc ||
        !Number.isFinite(audio.duration) || audio.duration <= 0) return;
    state.pending = null;
    if (record.seconds >= audio.duration - 2 || audio.currentTime >= 2) return;
    try {
      const fraction = record.seconds / audio.duration;
      if (typeof window.mBcallback === 'function') window.mBcallback(fraction);
      else audio.currentTime = record.seconds;
      window.music_bar?.goto?.(fraction);
    } catch { /* A live or non-seekable track can still play from its start. */ }
  }

  function checkpoint() {
    if (!active()) return;
    restore();
    const item = current();
    if (state.pending || rem.onLoadedData || !hasId(item) || audio.error || !audio.currentSrc ||
        !(audio.readyState >= 2) || !Number.isFinite(audio.duration) || audio.duration <= 0 ||
        !Number.isFinite(audio.currentTime)) return;
    // GD reuses one audio element. A pause from the previous song can arrive
    // after the queue selection changed, while the new song is still loading.
    if (audio.paused && !matches(item, state.playing)) return;
    const record = { source: item.source, id: String(item.id), index: Number(rem.playid),
      seconds: Math.floor(audio.currentTime) };
    state.used = true;
    state.playing = record;
    store(!audio.ended && audio.currentTime < audio.duration - 2 && valid(record) ? record : null);
  }

  if (fresh) {
    // The game polls while connected. Avoid timeupdate writes during the
    // muted shutdown grace period, when the clock may still be advancing.
    for (const event of ['playing', 'pause', 'seeked']) {
      audio.addEventListener?.(event, checkpoint);
    }
    audio.addEventListener?.('loadeddata', () => setTimeout(restore, 0));
    audio.addEventListener?.('ended', () => {
      if (active() && state.playing) store(null);
    });
  }

  if (op === 'status') {
    checkpoint();
    const status = run(command);
    return { ...status, resumeAt: offer(status)?.seconds || 0 };
  }
  if (op === 'play' && state.pending) {
    restore();
    if (state.pending) return { ok: true };
  }
  if (op === 'resume' || (op === 'play' && !current())) {
    const status = run({ op: 'status' });
    if (status?.prompt) return { ok: false, error: '请在播放器确认提示' };
    const record = offer(status);
    if (record) {
      state.used = true;
      state.pending = { record, until: Date.now() + 30000 };
      const displayed = rem.dislist;
      try {
        rem.dislist = 1;
        window.listClick(record.index);
        restore();
        return { ok: true };
      } catch {
        state.pending = null;
        return { ok: false, error: '续播失败，请重新选歌' };
      } finally {
        rem.dislist = displayed;
      }
    }
    if (op === 'resume') return unavailable;
  }
  if (['select', 'pause', 'prev', 'next', 'seek'].includes(op)) {
    state.pending = null;
    state.used = true;
  }
  return run(command);
})
