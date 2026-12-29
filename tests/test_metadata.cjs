'use strict';

// Synthetic GD page only. No network, media files or real audio devices.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');
const script = new vm.Script(fs.readFileSync(path.join(__dirname, '../player/metadata.js'), 'utf8'));

function page() {
  const actions = {}, writes = [];
  const audio = {
    currentTime: 1, paused: false, ended: false, volume: 1,
    currentSrc: 'https://example.invalid/test',
    play() { this.paused = false; return Promise.resolve(); },
    pause() { this.paused = true; }
  };
  const tags = new Proxy({
    title: '测试行', artist: '测试翻译', album: '', artwork: [{ src: 'art' }]
  }, { set(obj, key, value) { writes.push(key); obj[key] = value; return true; } });
  const session = {
    metadata: tags,
    setActionHandler(key, callback) { actions[key] = callback; }
  };
  const nodes = {
    'body > audio': audio,
    '#music-cover': { getAttribute: () => '/cover.jpg' }
  };
  const tracks = [{ source: 'test', id: 1, name: ' 曲目 &amp; 甲 ', artist: ['甲', '乙'], album: '合辑' },
                  { source: 'test', id: 2, name: '曲目乙', artist: '丙', album: '专辑' }];
  const rem = { playid: 0, playlist: 3, audio: [audio], lyric: { 1: '测试行' }, tlyric: { 1: '测试翻译' } };
  const origin = 'https://music.gdstudio.org';
  const ctx = vm.createContext({
    URL, rem,
    location: { origin, href: origin + '/' },
    mkPlayer: { lyrictitle: true, desktoplyrics: true, volume: 1 },
    musicList: { 3: { item: tracks } },
    navigator: { mediaSession: session },
    document: { title: '测试行', querySelector: key => nodes[key] }
  });
  ctx.top = ctx.window = ctx;
  const poll = () => JSON.parse(JSON.stringify(script.runInContext(ctx)));
  return { ctx, tags, actions, writes, audio, nodes, tracks, rem, poll };
}

function row(first, second = '', next = null) {
  const text = textContent => ({ nodeType: 3, textContent });
  return {
    classList: { contains: key => key === 'lrc-item' },
    childNodes: [text(first), { nodeName: 'BR' }, text(second), { nodeName: 'BR' }],
    nextElementSibling: next
  };
}
const highlighted = '#lyric li.lrc-item.lplaying';

test('Restrict changes to the GD top frame and return empty state before selection', () => {
  const { ctx, rem, poll } = page();
  ctx.top = {};
  assert.equal(poll(), null);
  ctx.top = ctx.window;
  ctx.location.origin = 'https://music.gdstudio.org.invalid';
  assert.equal(poll(), null);
  assert.equal(ctx.mkPlayer.lyrictitle, true);
  ctx.location.origin = 'https://music.gdstudio.org';
  delete rem.playid;
  assert.deepEqual(poll(), {
    title: '', artist: '', album: '', original: '', translation: '', next: '',
    playing: false, cover: '', trackKey: '', position: 1, boost: 0
  });
});

test('Repair overwritten titles on first and later polls without repeatedly rewriting SMTC', () => {
  const { ctx, tags, actions, writes, poll } = page();
  const snap = poll();
  assert.equal(ctx.mkPlayer.lyrictitle, false);
  assert.equal(ctx.mkPlayer.desktoplyrics, false);
  assert.equal(snap.title, '曲目 & 甲');
  assert.equal(snap.artist, '甲 / 乙');
  assert.equal(snap.album, '合辑');
  assert.equal(tags.title, snap.title);
  assert.equal(tags.artist, snap.artist);
  assert.equal(tags.album, snap.album);
  assert.deepEqual(tags.artwork, [{ src: 'art' }]);
  assert.equal(ctx.document.title, '曲目 & 甲 - 甲 / 乙');
  assert.equal(snap.playing, true);
  assert.equal(writes.length, 3);
  const pause = actions.pause;
  poll();
  assert.equal(actions.pause, pause);
  assert.equal(writes.length, 3);
  ctx.mkPlayer.lyrictitle = true;
  ctx.document.title = tags.title = '晚到的测试行';
  assert.equal(poll().trackKey, snap.trackKey);
  assert.equal(ctx.mkPlayer.lyrictitle, false);
  assert.equal(tags.title, snap.title);
  assert.equal(writes.length, 5);
  assert.equal(ctx.document.title, '曲目 & 甲 - 甲 / 乙');
});

test('Media actions are idempotent for selected media and never start an empty player', () => {
  const { audio, actions, poll } = page();
  let starts = 0, stops = 0;
  audio.play = () => { starts++; audio.paused = false; return Promise.resolve(); };
  audio.pause = () => { stops++; audio.paused = true; };
  poll();
  actions.play();
  actions.pause();
  actions.pause();
  assert.equal(poll().playing, false);
  assert.equal(stops, 1);
  assert.equal(starts, 0);
  audio.currentSrc = '';
  actions.play();
  assert.equal(starts, 0);
  audio.currentSrc = 'https://example.invalid/test';
  actions.play();
  actions.play();
  assert.equal(starts, 1);
  assert.equal(poll().playing, true);
  assert.deepEqual(Object.keys(actions).sort(), ['pause', 'play']);
});

test('LRC honors fractional timestamps, repeat tags, offsets and seeks with panel hidden', () => {
  const { audio, rem, poll } = page();
  rem.lyric_raw = encodeURIComponent('[offset:+100]\n[00:01.25][00:05.1]测试 A\n[00:01:875]测试 B\n[00:03.00]');
  rem.tlyric_raw = '[offset:+100]\n[00:01.25]翻译 A\n[00:01.875]翻译 B';
  audio.currentTime = 1.149;
  assert.equal(poll().original, '');
  audio.currentTime = 1.15;
  let p = poll();
  assert.equal(p.original, '测试 A');
  assert.equal(p.translation, '翻译 A');
  assert.equal(p.next, '测试 B');
  audio.currentTime = 1.8;
  assert.equal(poll().original, '测试 B');
  audio.currentTime = 3;
  assert.equal(poll().original, '');
  audio.currentTime = 5;
  p = poll();
  assert.equal(p.original, '测试 A');
  assert.equal(p.translation, '');
  audio.currentTime = 1.4;
  assert.equal(poll().original, '测试 A');
  audio.currentTime = 0;
  assert.equal(poll().original, '');
});

test('Parsed GD cues supersede stale DOM; fallback reads hidden rows and translation separately', () => {
  const { ctx, rem, nodes, audio, poll } = page();
  delete ctx.navigator.mediaSession;
  nodes[highlighted] = row('甲', '乙', row('丙'));
  rem.lyric = { 9: '行三', 1: '行一', 3: '行二' };
  rem.tlyric = { 3: '&nbsp;<em>翻译</em>\n二' };
  audio.currentTime = 4.25;
  const snap = poll();
  assert.equal(snap.original, '行二');
  assert.equal(snap.translation, '翻译 二');
  assert.equal(snap.next, '行三');
  assert.equal(snap.position, 4.25);
  audio.currentTime = 0;
  assert.equal(poll().original, '');
  rem.lyric = {};
  const fallback = poll();
  assert.equal(fallback.original, '甲');
  assert.equal(fallback.translation, '乙');
  assert.equal(fallback.next, '丙');
});

test('Literal percent signs and sparse translations do not corrupt adjacent cues', () => {
  const { audio, rem, poll } = page();
  rem.lyric_raw = encodeURIComponent('[00:01.10]行一') + '\n[00:01.80]100%';
  rem.tlyric_raw = '[00:01.10]翻译一';
  audio.currentTime = 1.4;
  assert.equal(poll().original, '行一');
  assert.equal(poll().translation, '翻译一');
  audio.currentTime = 1.9;
  assert.equal(poll().original, '100%');
  assert.equal(poll().translation, '');
});

test('A track transition cannot reuse old raw lyrics, highlighted row or cover', () => {
  const { rem, tracks, nodes, poll, tags } = page();
  nodes[highlighted] = row('旧行');
  rem.lyric_raw = '[00:01.00]旧行';
  rem.tlyric_raw = '[00:01.00]旧译';
  const first = poll();
  assert.equal(first.original, '旧行');
  assert.equal(first.cover, 'https://music.gdstudio.org/cover.jpg');
  rem.playid = 1;
  rem.lyric = {};
  let next = poll();
  assert.notEqual(first.trackKey, next.trackKey);
  assert.equal(tags.title, tracks[1].name);
  for (const key of ['cover', 'original', 'translation', 'next']) assert.equal(next[key], '');
  assert.equal(poll().original, '');
  rem.lyric = { 1: '新行' };
  assert.equal(poll().original, '新行');
  rem.lyric_raw = '[00:01.00]新行';
  tracks[1].pic = '//example.invalid/new.jpg';
  next = poll();
  assert.equal(next.original, '新行');
  assert.equal(next.translation, '');
  assert.equal(next.cover, 'https://example.invalid/new.jpg');
  delete tracks[1].pic;
  nodes['#music-cover'].getAttribute = () => '/images/player_cover.png';
  assert.equal(poll().cover, '');
  nodes['#music-cover'].getAttribute = () => 'file:///tmp/private';
  assert.equal(poll().cover, '');
  nodes['#music-cover'].getAttribute = () => '/new.jpg';
  assert.equal(poll().cover, 'https://music.gdstudio.org/new.jpg');
});

function graph(ctx, audio) {
  function node() {
    return {
      outputs: new Set(),
      connect(dest) { this.outputs.add(dest); },
      disconnect(dest) {
        if (dest === undefined) this.outputs.clear();
        else if (!this.outputs.delete(dest)) throw Error('no such path');
      }
    };
  }
  ctx.audioSource = node();
  ctx.audioSource.mediaElement = audio;
  ctx.filterNodes = [node(), node()];
  const gain = { ...node(), gain: {} };
  const compressor = { ...node(), threshold: {}, knee: {}, ratio: {}, attack: {}, release: {} };
  const dest = {};
  ctx.audioContext = {
    state: 'running', destination: dest, createGain: () => gain,
    createDynamicsCompressor: () => compressor
  };
  const tail = ctx.filterNodes.at(-1);
  tail.connect(dest);
  return { tail, dest, gain, compressor };
}

test('Volume boost requires GD’s existing graph, respects fades, slider and pause', () => {
  const { ctx, audio, poll } = page();
  ctx.AudioContext = class { constructor() { assert.fail('created a permanent audio graph'); } };
  assert.equal(poll().boost, 0);
  assert.equal(audio.volume, 1);
  audio.volume = 0.06;
  const { dest, tail, gain, compressor } = graph(ctx, audio);
  assert.equal(poll().boost, 4);
  assert.equal(audio.volume, 0.06);
  assert.ok(Math.abs(20 * Math.log10(gain.gain.value) - 4) < 1e-6);
  assert.deepEqual([...tail.outputs], [gain]);
  assert.deepEqual([...gain.outputs], [compressor]);
  assert.deepEqual([...compressor.outputs], [dest]);
  assert.ok(compressor.ratio.value >= 10);
  assert.ok(compressor.threshold.value < 0);
  audio.volume = 0;
  audio.paused = true;
  assert.equal(poll().boost, 4);
  assert.equal(audio.volume, 0);
  assert.equal(audio.currentSrc, 'https://example.invalid/test');
  assert.equal(audio.crossOrigin, undefined);
  const fresh = graph(ctx, audio);
  assert.equal(poll().boost, 4);
  assert.deepEqual([...fresh.tail.outputs], [fresh.gain]);
  assert.equal(compressor.outputs.size, 0);
});

test('No graph changes on suspended, unrelated or incomplete EQ pipelines', () => {
  const { ctx, audio, poll } = page();
  const { dest, tail } = graph(ctx, audio);
  ctx.audioContext.state = 'suspended';
  assert.equal(poll().boost, 0);
  ctx.audioContext.state = 'running';
  ctx.audioSource.mediaElement = {};
  assert.equal(poll().boost, 0);
  ctx.audioSource.mediaElement = audio;
  ctx.audioContext.createGain = () => { throw Error('unavailable'); };
  assert.equal(poll().boost, 0);
  assert.deepEqual([...tail.outputs], [dest]);
});

test('Mixer cue timing accounts for entry, replacement, silence and re-entry', () => {
  const { ctx, rem, audio, poll } = page();
  ctx.gdDelayMs = 110;
  rem.lyric_raw = '[00:01.00]初始行\n[00:02.00]下一行\n[00:03.00]\n[00:04.00]末行';
  for (const [time, expected] of [
    [1.20,''],[1.22,'初始行'],[2.10,'初始行'],[2.12,'下一行'],
    [3.18,'下一行'],[3.20,''],[4.20,''],[4.22,'末行'],[1.22,'初始行']
  ]) {
    audio.currentTime = time;
    assert.equal(poll().original, expected);
  }
});
