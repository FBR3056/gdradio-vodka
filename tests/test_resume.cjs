'use strict';
// Offline GD controls. The audio object has a clock and events only.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const source = name => new vm.Script(fs.readFileSync(path.join(__dirname, '../player', name), 'utf8'));
const phone = source('phone-page.js');
const resume = source('resume-page.js');
const key = 'gd-radio.resume.v1';
const track = id => ({ source: 'fixture', id, name: 'Song ' + id, url: 'private' });
const record = { source: 'fixture', id: '22', index: 1, seconds: 37 };
const saved = () => new Map([[key, JSON.stringify(record)]]);

function fixture(data = new Map()) {
  const calls = [], listeners = {}, timers = [];
  const emit = type => listeners[type]?.forEach(fn => fn());
  const queue = [track(11), track(22)];
  const audio = {
    paused: true, duration: NaN, currentTime: 0, readyState: 0, currentSrc: '',
    addEventListener(type, fn) { (listeners[type] ??= []).push(fn); },
    play() { this.paused = false; emit('playing'); return Promise.resolve(); },
    pause() { this.paused = true; emit('pause'); }
  };
  const rem = { audio: [audio], dislist: 3, order: 2 };
  let now = 1000;
  const ctx = vm.createContext({
    location: { origin: 'https://music.gdstudio.org' },
    document: { querySelector: () => null },
    Date: { now: () => now },
    setTimeout(fn) { timers.push(fn); },
    rem, musicList: [{ item: [] }, { item: queue }, { item: [] }, { item: [] }],
    localStorage: {
      getItem: k => data.get(k),
      setItem(k, v) { calls.push(['write', k]); data.set(k, v); },
      removeItem: k => data.delete(k)
    },
    listClick(i) {
      calls.push(['pick', rem.dislist, i]);
      rem.playlist = rem.dislist;
      rem.playid = i;
      rem.onLoadedData = () => { audio.currentTime = 0; rem.onLoadedData = null; };
    },
    mBcallback(f) { audio.currentTime = f * audio.duration; calls.push(['seek', audio.currentTime]); },
    music_bar: { goto(f) { calls.push(['bar', f]); } }
  });
  ctx.top = ctx.window = ctx;
  const run = (op = 'status', options) => resume.runInContext(ctx)({ op, ...options }, phone.runInContext(ctx));
  function load(seconds = 120) {
    Object.assign(audio, { duration: seconds, currentSrc: 'fixture', readyState: 4 });
    emit('loadeddata');
    rem.onLoadedData?.();
    timers.splice(0).forEach(fn => fn());
  }
  return { rem, audio, ctx, data, run, load, queue, emit, calls, listeners, wait(ms) { now += ms; } };
}

test('Persist the clock only, then offer resume without playing on reconnect or polling', () => {
  const first = fixture();
  const { ctx, data, run, emit, load, audio, listeners, calls } = first;
  ctx.rem.dislist = 1;
  ctx.listClick(1);
  load();
  audio.play();
  audio.currentTime = 37.25;
  assert.equal(run().resumeAt, 0);
  emit('timeupdate');
  run();
  assert.deepEqual([...data.keys()], [key]);
  assert.deepEqual(JSON.parse(data.get(key)), record);
  assert.equal(listeners.pause.length, 1);
  assert.equal(calls.filter(row => row[0] === 'write').length, 1);
  audio.currentTime = 41.5;
  emit('timeupdate');
  assert.equal(JSON.parse(data.get(key)).seconds, 37);
  audio.pause();
  assert.equal(JSON.parse(data.get(key)).seconds, 41);
  assert.equal(run().resumeAt, 0);
  assert.equal(run('resume').ok, false);
  assert.equal(audio.paused, true);

  const next = fixture(data);
  assert.equal(next.run().resumeAt, 41);
  assert.equal(next.run().resumeAt, 41);
  assert.deepEqual(next.calls, []);
  assert.equal(next.run('resume').ok, true);
  assert.equal(next.run('resume').ok, false);
  assert.equal(next.run('play').ok, true);
  assert.equal(next.rem.dislist, 3);
  assert.equal(next.run().resumeAt, 0);
  assert.deepEqual(next.calls, [['pick', 1, 1]]);
  next.load();
  next.audio.play();
  next.emit('loadeddata');
  next.run();
  assert.equal(next.audio.currentTime, 41);
  assert.deepEqual(next.calls.filter(row => row[0] === 'seek'), [['seek', 41]]);
  assert(next.calls.some(row => row[0] === 'bar' && row[1] === 41 / 120));
});

test('Play follows the saved source and ID after reordering, but respects an existing selection', async () => {
  const { queue, run, load, audio, calls, rem } = fixture(saved());
  queue.reverse();
  queue[0].id = '22';
  queue[1] = { ...track(22), source: 'different' };
  assert.equal(run().resumeAt, 37);
  assert.equal(run('play').ok, true);
  assert.deepEqual(calls, [['pick', 1, 0]]);
  load();
  assert.equal(audio.currentTime, 37);
  audio.play();
  audio.pause();
  rem.playid = 1;
  audio.currentTime = 16;
  assert.equal((await run('play')).ok, true);
  assert.equal(audio.currentTime, 16);
  assert.equal(calls.filter(v => v[0] === 'pick').length, 1);
});

test('Missing item, changed source, prompts and recommendation mode block automatic selection', () => {
  for (const change of [
    f => f.queue.pop(),
    f => { f.queue[1].source = 'other'; },
    f => { f.ctx.document.querySelector = () => ({}); },
    f => { f.rem.order = 4; },
    f => { f.rem.playlist = 1; f.rem.playid = 0; },
    f => { f.audio.paused = false; },
    f => { delete f.rem.audio; }
  ]) {
    const f = fixture(saved());
    assert.equal(f.run().resumeAt, 37);
    change(f);
    assert(!f.run().resumeAt);
    assert.equal(f.run('resume').ok, false);
    assert.deepEqual(f.calls, []);
  }
});

test('Pending seeks cannot follow a skip, manual action, loading timeout or shortened track', () => {
  for (const change of [
    f => { f.rem.playid = 0; },
    f => { f.queue[1].id = 91; },
    f => f.wait(31000),
    f => f.run('pause'),
    f => { f.ctx.nextMusic = () => {}; f.run('next'); },
    f => { f.audio.error = {}; }
  ]) {
    const f = fixture(saved());
    assert.equal(f.run('resume').ok, true);
    change(f);
    f.load();
    f.run();
    assert.equal(f.audio.currentTime, 0);
  }
  const f = fixture(saved());
  f.run('resume');
  f.load(38);
  assert.equal(f.audio.currentTime, 0);
});

test('Never save the prior track clock under a new ID, and clear completed tracks', () => {
  const { ctx, run, data, audio, rem, load, emit } = fixture();
  ctx.rem.dislist = 1;
  ctx.listClick(1);
  load();
  audio.play();
  audio.currentTime = 37;
  run();
  rem.playid = 0;
  audio.pause();
  run();
  assert.deepEqual(JSON.parse(data.get(key)), record);
  audio.currentTime = 72;
  audio.play();
  assert.equal(JSON.parse(data.get(key)).id, '11');
  audio.currentTime = 119;
  run();
  assert.equal(data.size, 0);
  audio.currentTime = 71;
  emit('seeked');
  assert.equal(data.size, 1);
  emit('ended');
  assert.equal(data.size, 0);
});

test('Corrupt records, blocked storage and foreign pages never trigger resume', () => {
  for (const raw of ['bad', ' '.repeat(513), ...[
    { id: 'https://private.invalid' }, { source: [] }, { index: -2 },
    { seconds: -1 }, { seconds: 604801 }, { seconds: '15' }
  ].map(overrides => JSON.stringify({ ...record, ...overrides }))]) {
    const f = fixture(new Map([[key, raw]]));
    assert.equal(f.run().resumeAt, 0);
    assert.equal(f.run('resume').ok, false);
    assert.deepEqual(f.calls, []);
  }
  const f = fixture(saved());
  Object.defineProperty(f.ctx, 'localStorage', { get() { throw Error('blocked'); } });
  assert.equal(f.run().resumeAt, 0);
  assert.equal(f.run('play').ok, true);
  f.load();
  f.audio.play();
  f.audio.currentTime = 32;
  assert.equal(f.run().position, 32);
  f.ctx.top = {};
  assert.equal(f.run('resume'), null);
  f.ctx.top = f.ctx;
  f.ctx.location.origin += '.invalid';
  assert.equal(f.run('resume'), null);
});
