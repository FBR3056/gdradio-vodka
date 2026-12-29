'use strict';
// The fixture exposes only the desktop page's controls. No network or media.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const pageScript = new vm.Script(fs.readFileSync(path.join(__dirname, '../player/phone-page.js'), 'utf8'));

function track(id) {
  return { id, name: '歌曲 ' + id, artist: ['甲', '乙'], source: 'fixture', url: 'private' };
}

function fixture() {
  const calls = [];
  const nodes = {};
  const rem = { dislist: 2, playlist: 1, playid: 0 };
  const musicList = [
    { item: [] },
    { item: Array.from({ length: 12 }, (_, index) => track(index)) },
    { item: [track(1)] },
    { name: '我的收藏', item: [track(53)] },
    { name: '歌单甲', id: 123, creatorID: 'user', item: [] }
  ];
  const audio = {
    currentTime: 25.25, duration: 120, volume: 0.04, currentSrc: 'mock', paused: false,
    play() { calls.push('play'); this.paused = false; return Promise.resolve(); },
    pause() { calls.push('pause'); this.paused = true; }
  };
  rem.audio = [audio];
  const ctx = vm.createContext({
    location: { origin: 'https://music.gdstudio.org' },
    document: { querySelector: selector => nodes[selector] || null },
    rem, musicList,
    listClick(i) { calls.push(['pick', rem.dislist, i]); },
    prevMusic() { calls.push('prev'); },
    nextMusic() { calls.push('next'); },
    volume_bar: { percent: 0.8, goto(level) { this.percent = level; } },
    mBcallback(percent) { calls.push(['seek', percent]); audio.currentTime = percent * audio.duration; },
    vBcallback(level) { calls.push(['volume', level]); audio.volume = level; },
    searchBox() {
      nodes['#search-wd'] = {};
      nodes['#music-type select'] = { value: 'album' };
    },
    searchSubmit() {
      rem.wd = nodes['#search-wd'].value;
      musicList[0].item = [];
      rem.dislist = 0;
      calls.push(['search', rem.wd, nodes['#music-type select'].value]);
    }
  });
  ctx.top = ctx.window = ctx;
  const run = command => pageScript.runInContext(ctx)(command);
  const list = (kind, offset = 0, key) => run({ op: 'list', kind, offset, key });
  return { ctx, run, list, calls, rem, musicList, audio, nodes };
}

test('Only the ready GD top frame accepts actions, including before selection', () => {
  const { ctx, run, rem, calls } = fixture();
  delete rem.playlist;
  delete rem.playid;
  assert.equal(run({ op: 'status' }).ready, true);
  assert.equal(run({ op: 'status' }).playing, false);
  assert.equal(run({ op: 'next' }).ok, false);
  const previous = rem.audio;
  delete rem.audio;
  assert.equal(run({ op: 'status' }).ready, false);
  assert.equal(run({ op: 'play' }).ok, false);
  rem.audio = previous;
  ctx.top = {};
  assert.equal(run({ op: 'play' }), null);
  ctx.top = ctx.window;
  ctx.location.origin += '.invalid';
  assert.equal(run({ op: 'search', query: '测试' }), null);
  assert.deepEqual(calls, []);
});

test('Queue paging, active status, stable opaque keys and stale row rejection', () => {
  const { list, run, musicList, rem, calls } = fixture();
  const first = list('queue');
  assert.equal(first.total, 12);
  assert.equal(first.items.length, 5);
  assert.equal(first.items[0].active, true);
  assert.equal(first.items[1].artist, '甲 / 乙');
  assert.match(first.items[0].key, /^[A-Za-z0-9_:.~-]{1,30}$/);
  assert.equal(first.items[0].key, list('queue').items[0].key);
  assert.equal(JSON.stringify(first).includes('private'), false);
  const page = list('queue', 10);
  assert.equal(page.items.length, 2);
  assert.equal(page.items[0].title, '歌曲 10');
  assert.equal(run({ op: 'select', key: first.items[0].key }).ok, false);
  assert.equal(run({ op: 'select', key: page.items[0].key }).ok, true);
  assert.equal(rem.dislist, 2);
  musicList[1].item[10].id = 200;
  assert.equal(run({ op: 'select', key: page.items[0].key }).ok, false);
  const old = list('history').items[0];
  musicList[2].item.unshift(track(203));
  assert.equal(run({ op: 'select', key: old.key }).ok, false);
  assert.deepEqual(calls, [['pick', 1, 10]]);
});

test('Favorites and lazily opened playlists do not start playback during browsing', () => {
  const { list, run, musicList, nodes, calls } = fixture();
  const [fav, imported] = list('playlists').items;
  assert.equal(fav.title, '我的收藏');
  assert.equal(list('songs', 0, fav.key).items[0].title, '歌曲 53');
  assert.equal(list('favorites').items[0].title, '歌曲 53');
  nodes['#sheet .sheet-item[data-no="4"] .sheet-name'] = { click: () => calls.push('open') };
  assert(list('songs', 0, imported.key).loading);
  assert(list('songs', 0, imported.key).loading);
  musicList[4].item = [track(26)];
  const selected = list('songs', 0, imported.key).items[0];
  assert.equal(selected.title, '歌曲 26');
  assert.equal(list('songs', 0, 'missing').items.length, 0);
  assert.deepEqual(calls, ['open']);
  assert.equal(run({ op: 'select', key: selected.key }).ok, true);
  assert.deepEqual(calls, ['open', ['pick', 4, 0]]);
});

test('Search submits through GD controls and leaves user prompts pending', () => {
  const { list, run, rem, musicList, nodes, calls } = fixture();
  for (const query of ['', 'GDSTUDIO', 'https://example.invalid/', '<img>']) {
    assert.equal(run({ op: 'search', query }).ok, false);
  }
  assert.equal(run({ op: 'search', query: '  甲  ' }).ok, true);
  assert.equal(list('results').loading, true);
  nodes['.layui-layer-dialog .layui-layer-btn'] = { click() { assert.fail('Unrequested consent'); } };
  assert.match(list('results').error, /确认/);
  assert.equal(run({ op: 'status' }).prompt, true);
  assert.equal(run({ op: 'status' }).playing, true);
  assert.equal(run({ op: 'search', query: '乙' }).ok, false);
  delete nodes['.layui-layer-dialog .layui-layer-btn'];
  assert.equal(run({ op: 'status' }).prompt, false);
  musicList[0].item.push(track(5));
  const result = list('results').items[0];
  assert.equal(result.title, '歌曲 5');
  assert.equal(run({ op: 'select', key: result.key }).ok, true);
  assert.deepEqual(calls, [['search', '甲', 'track'], ['pick', 0, 0]]);
  assert.equal(rem.wd, '甲');
});

test('Transport is idempotent and respects the GD progress and volume controls', async () => {
  const { run, audio, calls } = fixture();
  assert.equal(run({ op: 'status' }).position, 25.25);
  assert.equal(run({ op: 'status' }).volume, 80);
  for (const op of ['play', 'pause', 'pause', 'play', 'next', 'prev']) {
    assert((await run({ op })).ok);
  }
  assert(run({ op: 'volume', value: 60 }).ok);
  assert.equal(run({ op: 'status' }).volume, 60);
  assert(run({ op: 'seek', value: 90 }).ok);
  assert.equal(audio.currentTime, 90);
  assert.equal(run({ op: 'seek', value: Infinity }).ok, false);
  assert.equal(run({ op: 'volume', value: '50' }).ok, false);
  assert.equal(run({ op: 'download' }).ok, false);
  audio.duration = Infinity;
  assert.equal(run({ op: 'status' }).duration, 0);
  assert.equal(run({ op: 'seek', value: 12 }).ok, false);
  assert.deepEqual(calls, ['pause', 'play', 'next', 'prev', ['volume', 0.6], ['seek', 0.75]]);
});

function preferences() {
  const f = fixture();
  const { ctx, rem, nodes, musicList } = f;
  rem.order = 2;
  rem.playid = 1;
  const storage = { order: 2, fav: structuredClone(musicList[3].item) };
  const writes = [];
  const button = nodes['.btn-order'] = {};
  let toggles = 0;
  ctx.playerSavedata = (key, value) => {
    writes.push(key);
    storage[key] = structuredClone(value);
  };
  ctx.playerReaddata = key => structuredClone(storage[key]);
  ctx.addDelFav = item => {
    ++toggles;
    const entries = musicList[3].item;
    if (entries.some(row => row.id == item.id && row.source == item.source)) {
      nodes['.layui-layer-dialog .layui-layer-btn'] = {};
      return;
    }
    entries.push(item);
    ctx.playerSavedata('fav', entries);
  };
  const status = () => f.run({ op: 'status' });
  const save = token => f.run({ op: 'favorite', token });
  return { ...f, status, save, storage, writes, button, toggles: () => toggles };
}

test('Favorite adds once, matches provider plus ID, and never triggers removal', () => {
  const { status, save, list, storage, musicList, toggles, calls, audio, rem } = preferences();
  const { token, favorite } = status();
  assert.match(token, /^[\w:.~-]{1,30}$/);
  assert.equal(favorite, false);
  musicList[3].item.push({ ...track(1), source: 'another' });
  assert.equal(save(token).ok, true);
  assert.equal(storage.fav.at(-1).id, 1);
  assert.equal(list('favorites').items.at(-1).title, '歌曲 1');
  musicList[3].item = structuredClone(storage.fav);
  musicList[3].item.at(-1).id = '1';
  assert.equal(status().favorite, true);
  assert.equal(status().token, token);
  assert.equal(save(token).ok, true);
  assert.equal(status().prompt, false);
  assert.equal(toggles(), 1);
  assert.deepEqual(calls, []);
  assert.equal(audio.currentTime, 25.25);
  assert.equal(rem.dislist, 2);
});

test('Favorite refuses missing or stale tokens and a full collection', () => {
  const { status, save, rem, musicList, toggles } = preferences();
  const before = status().token;
  rem.playid = 2;
  assert.equal(save(before).ok, false);
  const second = status().token;
  assert.notEqual(second, before);
  musicList[1].item[2].id = 18;
  assert.equal(save(second).ok, false);
  assert.equal(save().ok, false);
  delete rem.playid;
  assert.equal(status().token, '');
  assert.equal(status().favorite, false);
  assert.equal(save('').ok, false);
  rem.playid = 1;
  assert.notEqual(status().token, before);
  musicList[3].item = Array.from({ length: 1000 }, (_, i) => track(i + 100));
  assert.match(save(status().token).error, /已满/);
  assert.equal(toggles(), 0);
});

test('Mode persists the GD loop, shuffle and single settings without opening recommendation', () => {
  const { status, run, ctx, rem, storage, button, calls } = preferences();
  ctx.orderChange = () => { throw Error('unexpected recommendation toggle'); };
  assert.equal(status().mode, 2);
  for (const [value, name] of [[3, '随机播放'], [1, '单曲循环'], [2, '列表循环']]) {
    assert.equal(run({ op: 'mode' }).ok, true);
    assert.equal(status().mode, value);
    assert.equal(storage.order, value);
    assert.equal(button.title, name);
  }
  rem.order = 4;
  assert.equal(run({ op: 'mode' }).ok, true);
  assert.equal(rem.order, 1);
  delete rem.playlist;
  assert.equal(run({ op: 'mode' }).ok, true);
  assert.equal(rem.order, 2);
  delete rem.order;
  assert.equal(status().mode, 0);
  assert.equal(run({ op: 'mode' }).ok, false);
  assert.deepEqual(calls, []);
});

test('Pending prompts and storage failures leave the collection and mode intact', () => {
  const { status, save, run, nodes, ctx, musicList, storage, writes } = preferences();
  const token = status().token;
  nodes['.layui-layer-dialog .layui-layer-btn'] = {};
  assert.match(save(token).error, /确认/);
  assert.match(run({ op: 'mode' }).error, /确认/);
  assert.deepEqual(writes, []);
  assert.equal(status().prompt, true);
  delete nodes['.layui-layer-dialog .layui-layer-btn'];
  for (const writer of [() => { throw Error('quota exceeded'); }, () => {}]) {
    ctx.playerSavedata = writer;
    assert.match(save(token).error, /保存失败/);
    assert.equal(status().favorite, false);
    assert.deepEqual(musicList[3].item, storage.fav);
    assert.match(run({ op: 'mode' }).error, /保存失败/);
    assert.equal(status().mode, 2);
    assert.equal(storage.order, 2);
  }
});
