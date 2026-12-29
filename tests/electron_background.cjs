'use strict';
// Run with Electron and an isolated --user-data-dir. The game is represented
// by a local pipe server, GD by a synthetic page, and the audio by a JS object.
const { app, BrowserWindow, session } = require('electron');
const assert = require('node:assert/strict');
const { once } = require('node:events');
const net = require('node:net');
const path = require('node:path');
const os = require('node:os');
const { setTimeout: delay } = require('node:timers/promises');
const address = process.platform === 'win32'
  ? '\\\\.\\pipe\\gd-background-' + process.pid
  : path.join(os.tmpdir(), 'gd-background-' + process.pid + '.sock');
const server = net.createServer();
let disconnectedAt = 0;

const html = [
  '<!doctype html><meta charset="utf-8">',
  '<input id="search-wd"><div id="music-type"><select><option value="track"></option></select></div>',
  '<script>',
  'const relaunch = sessionStorage.getItem("relaunch");',
  'Object.defineProperty(window,"localStorage",{value:window.sessionStorage});',
  'function playerSavedata(key,value){ localStorage.setItem(key,JSON.stringify(value)); }',
  'function playerReaddata(key){ return JSON.parse(localStorage.getItem(key)); }',
  'function addDelFav(row){ musicList[3].item.push(row); playerSavedata("fav",musicList[3].item); }',
  'var musicList = [{item:[]}, {item:[',
  '  {name:"第一首",artist:"甲",id:1,source:"fixture"}, {name:"第二首",artist:"乙",id:2,source:"fixture"}]}, {item:[]}, {item:playerReaddata("fav")||[]}];',
  'var music = {currentSrc:relaunch?"":"mock",readyState:4,paused:true,volume:0.8,duration:90,currentTime:relaunch?0:12,',
  '  play(){ this.paused=false; return Promise.resolve(); },pause(){ this.paused=true; }};',
  'var rem={audio:[music],playlist:relaunch?undefined:1,dislist:1,playid:relaunch?undefined:0,order:playerReaddata("order")||2};',
  'function listClick(i){ rem.playlist=rem.dislist; rem.playid=i; music.currentSrc="mock"; music.currentTime=0; music.play(); }',
  'function searchBox(){}',
  'function searchSubmit(){',
  '  rem.wd=document.getElementById("search-wd").value;',
  '  musicList[0].item=[{name:rem.wd,artist:"丙",id:3}];',
  '}',
  'function vBcallback(fraction){ music.volume=fraction; }',
  '</script>'
].join('\n');

function fail(error) {
  console.error(error);
  app.exit(1);
}

async function until(check, message) {
  const deadline = Date.now() + 4000;
  while (Date.now() < deadline) {
    const result = check();
    if (result) return result;
    await delay(20);
  }
  throw Error(message);
}

// Read the actual little-endian frames as the native plugin receives them.
// Socket chunks may include multiple messages or stop between any two bytes.
function readFrames(peer) {
  let wire = Buffer.alloc(0);
  const frames = [];
  peer.on('data', chunk => {
    wire = Buffer.concat([wire, chunk]);
    while (wire.length >= 4) {
      const size = wire.readUInt32LE(0);
      if (!size || size > 102405) return fail(Error('Invalid payload size ' + size));
      if (wire.length < size + 4) break;
      const packet = wire.subarray(4, size + 4);
      wire = wire.subarray(size + 4);
      if (packet[0] === 84) {
        frames.push(['T', packet[5] & 1, ...packet.subarray(6).toString().split('\t')]);
      } else {
        frames.push(packet.toString().split('\t'));
      }
    }
  });
  return {
    frames,
    matching: check => until(() => frames.find(check), 'Missing frame ' + check),
    reply: id => until(() => frames.find(row => row[0] === 'R' + id), 'Missing reply ' + id)
  };
}

async function run() {
  if (!process.argv.includes('--gd-game')) process.argv.push('--gd-game');
  await app.whenReady();
  const profile = session.fromPartition('persist:gd-radio');
  profile.protocol.handle('https', request => request.url === 'https://music.gdstudio.org/'
    ? new Response(html, { headers: { 'Content-Type': 'text/html; charset=utf-8' } })
    : new Response('', { status: 404 }));
  require('../player/install.cjs').installer = () => ({
    install: async () => true, root: () => path.resolve(__dirname, '../mods')
  });
  const transport = require('../player/bridge.cjs');
  transport.Bridge = class TestBridge extends transport.Bridge {
    constructor() { super(address); }
  };
  server.listen(address);
  await once(server, 'listening');
  const connected = once(server, 'connection');
  require('../player/main.cjs');
  const [peer] = await connected;
  const { frames, matching, reply } = readFrames(peer);
  const [win] = BrowserWindow.getAllWindows();
  assert.equal(win.isVisible(), false);
  const first = await matching(row => row[0] === 'P1');
  assert.match(first[6], /^[\w:.~-]{1,30}$/);
  assert.deepEqual(first, ['P1', '12', '90', '80', '2', '0', first[6], '0']);
  await matching(row => row[0] === 'T' && row[1] === 0 && row[2] === '第一首');

  peer.write('81\topenshell\n82\tshow\textra\n83\tvolume\tabc\n1\tplay\n2\tlist\tqueue\t0\n');
  assert.deepEqual(await reply(1), ['R1', '1', '', '0', '0']);
  const page = await reply(2);
  assert.deepEqual(page.slice(0, 5), ['R2', '1', '', '2', '0']);
  assert.deepEqual(page.slice(6, 9), ['1', '第一首', '甲']);
  assert.deepEqual(page.slice(10), ['0', '第二首', '乙']);
  assert.equal(frames.some(row => /^R8[123]$/.test(row[0])), false);
  assert.equal(win.isVisible(), false);
  assert.match(page[9], /^[\w:.~-]{1,30}$/);
  await matching(row => row[0] === 'T' && row[1] === 1 && row[2] === '第一首');
  peer.write('3\tselect\t' + page[9] + '\n4\tvolume\t35\n');
  assert.equal((await reply(3))[1], '1');
  assert.equal((await reply(4))[1], '1');
  await matching(row => row[0] === 'T' && row[1] === 1 && row[2] === '第二首');
  const second = await matching(row => row[0] === 'P1' && row[3] === '35');
  assert.deepEqual(second, ['P1', '0', '90', '35', '2', '0', second[6], '0']);
  assert.notEqual(first[6], second[6]);
  peer.write('12\tfavorite\t' + first[6] + '\n13\tfavorite\t' + second[6] + '\n14\tmode\n');
  assert.equal((await reply(12))[1], '0');
  assert.equal((await reply(13))[2], '已加入我的收藏');
  assert.equal((await reply(14))[2], '随机播放');
  await matching(row => row[0] === 'P1' && row[4] === '3' && row[5] === '1');

  const query = Buffer.from('5\tsearch\t海浪\n6\tlist\tresults\t0\n');
  const split = query.indexOf('海') + 1;
  peer.write(query.subarray(0, split));
  await delay(40);
  peer.write(query.subarray(split));
  assert.equal((await reply(5))[1], '1');
  const results = await reply(6);
  assert.deepEqual(results.slice(6), ['0', '海浪', '丙']);
  peer.write('7\tselect\t' + page[9] + '\n8\tselect\t' + results[5] + '\n');
  assert.equal((await reply(7))[1], '0');
  assert.equal((await reply(8))[1], '1');
  await matching(row => row[0] === 'T' && row[1] === 1 && row[2] === '海浪');
  await win.webContents.executeJavaScript(
    'document.body.insertAdjacentHTML("beforeend",\'<div class="layui-layer-dialog"><div class="layui-layer-btn"></div></div>\')'
  );
  await matching(row => row[0] === 'P2');
  assert.equal(win.isVisible(), false);
  peer.write('9\tshow\n');
  assert.equal((await reply(9))[1], '1');
  await until(() => win.isVisible(), 'Cannot show GD on demand');
  await win.webContents.executeJavaScript('document.querySelector(".layui-layer-dialog").remove()');
  peer.write('10\tseek\t60\n11\tpause\n');
  assert.equal((await reply(10))[1], '1');
  assert.equal((await reply(11))[1], '1');
  await matching(row => row[0] === 'P1' && row[1] === '60');
  await matching(row => row[0] === 'T' && row[1] === 0 && row[2] === '海浪');
  win.close();
  await until(() => !win.isVisible(), 'Player did not hide on close');
  assert(!win.isDestroyed());
  console.log('PASS background GD launch, queue, UTF-8 search, select, volume, malformed input and foreground');

  const reconnected = once(server, 'connection');
  peer.destroy();
  await until(() => win.webContents.isAudioMuted(), 'Player did not mute on disconnect');
  const [again] = await reconnected;
  const resumed = readFrames(again);
  await resumed.matching(row => row[0] === 'T' && row[2] === '海浪');
  assert.equal(win.webContents.isAudioMuted(), false);
  again.write('15\tlist\tqueue\t0\n');
  const queue = await resumed.reply(15);
  again.write('16\tselect\t' + queue[9] + '\n17\tseek\t37\n');
  assert.equal((await resumed.reply(16))[1], '1');
  assert.equal((await resumed.reply(17))[1], '1');
  await resumed.matching(row => row[0] === 'P1' && row[1] === '37');
  await win.webContents.executeJavaScript('sessionStorage.setItem("relaunch", "1")');
  const reloaded = once(win.webContents, 'did-finish-load');
  win.webContents.reload();
  await reloaded;
  const offer = await resumed.matching(row => row[0] === 'P1' && row[7] === '37');
  assert.deepEqual(offer,['P1','0','90','80','3','0','','37']);
  assert.equal(await win.webContents.executeJavaScript('music.paused'), true);
  resumed.frames.length = 0;
  again.write('18\tresume\n');
  assert.equal((await resumed.reply(18))[1], '1');
  await resumed.matching(row => row[0] === 'T' && row[1] === 1 && row[2] === '第二首');
  await resumed.matching(row => row[0] === 'P1' && row[1] === '37' && row[4] === '3' && row[5] === '1');
  assert.equal(win.isVisible(), false);
  console.log('PASS persisted favorite and mode, deferred resume across page reload');
  server.close();
  disconnectedAt = Date.now();
  again.destroy();
  await until(() => win.webContents.isAudioMuted(), 'Player did not mute after game exit');
  setTimeout(() => fail(Error('Game exit did not shut down GD within the grace period')), 7500);
}

// Observe the real application shutdown. A reconnect failure must not extend
// the six-second grace period indefinitely.
app.once('will-quit', event => {
  const elapsed = Date.now() - disconnectedAt;
  if (!disconnectedAt || elapsed < 5700 || elapsed > 7500) {
    event.preventDefault();
    return fail(Error('Unexpected application shutdown after ' + elapsed + ' ms'));
  }
  console.log('PASS reconnect and automatic shutdown after ' + elapsed + ' ms');
});
setTimeout(() => fail(Error('Background integration timeout')), 27000);
run().catch(fail);
