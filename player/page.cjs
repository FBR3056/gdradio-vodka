'use strict';
const fs = require('node:fs');
const path = require('node:path');
const { nativeImage } = require('electron');
const { clean, SIDE } = require('./bridge.cjs');
const SNAPSHOT = fs.readFileSync(path.join(__dirname,'metadata.js'),'utf8');
const {detect} = require('./station.cjs');
// ViceWave targets 350 ms of queued audio. Allow about 60 ms for polling,
// 100 ms to release the last cue and 80 ms to reach half opacity on the next.
const DELAYED = '((gdDelayMs)=>(' + SNAPSHOT + '))(110)';
const SITE = 'https://music.gdstudio.org';
function allowed(url) {
  try { return new URL(url).origin === SITE; } catch { return false; }
}

// Only use the page's already loaded cover. Never accept an arbitrary file
// name, issue a new download, or read image data from another application.
function visibleArt(expected, side) {
  const img = document.getElementById('music-cover');
  if (location.origin !== 'https://music.gdstudio.org' || !img || img.tagName !== 'IMG' ||
      !img.complete || !img.naturalWidth || img.currentSrc !== expected) return null;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = side;
  const w = img.naturalWidth, h = img.naturalHeight, n = Math.min(w,h);
  try {
    canvas.getContext('2d').drawImage(img,(w-n)/2,(h-n)/2,n,n,0,0,side,side);
    return { pixels: canvas.toDataURL() };
  } catch {
    // Cross-origin cover. Use only its unobstructed on-screen rectangle.
    const r = img.getBoundingClientRect();
    const size = Math.floor(Math.min(r.width,r.height)) - 4;
    const x = Math.ceil(r.left+(r.width-size)/2), y = Math.ceil(r.top+(r.height-size)/2);
    if (size<32 || size>900 || x<0 || y<0 || x+size>innerWidth || y+size>innerHeight) return null;
    for (const fx of [.12,.5,.88]) for (const fy of [.12,.5,.88]) {
      if (document.elementFromPoint(x+size*fx,y+size*fy)!==img) return null;
    }
    return { x,y,width:size,height:size };
  }
}
async function pixelsOf(wc, cover) {
  if (!allowed(wc.getURL()) || typeof cover!=='string' || cover.length>4096 ||
      !cover.startsWith('https://')) return null;
  const script = '(' + visibleArt.toString() + ')(' + JSON.stringify(cover) + ',' + SIDE + ')';
  const info = await wc.executeJavaScript(script);
  if (!info || !allowed(wc.getURL())) return null;
  let image;
  if (typeof info.pixels==='string' && info.pixels.startsWith('data:image/png;base64,') &&
      info.pixels.length<=210000) {
    image = nativeImage.createFromDataURL(info.pixels);
  } else {
    const { x,y,width,height } = info;
    if (![x,y,width,height].every(Number.isSafeInteger) || x<0 || y<0 || width!==height ||
        width<32 || width>900 || x>16000 || y>16000) return null;
    image = await wc.capturePage({x,y,width,height},{stayHidden:true,stayAwake:true});
    const check = await wc.executeJavaScript(script);
    if (!check || check.x!==x || check.y!==y || check.width!==width) return null;
  }
  if (image.isEmpty()) return null;
  return image.resize({ width:SIDE,height:SIDE,quality:'best' }).toBitmap({scaleFactor:1});
}

function follow(win, bridge, onStatus, root, appName='GDStudio') {
  let checked=0, scan=false;
  function station() {
    if (!bridge.connected) { checked=0; return; }
    if (!root || scan || Date.now()<checked) return;
    checked=Date.now()+2500;
    scan=true;
    const socket=bridge.socket;
    detect(root()).then(mode=>{
      if (socket===bridge.socket && mode!==null) {
        bridge.wktt=mode;
        checked=Date.now()+30000;
      }
    }).finally(()=>{scan=false;});
  }
  const wc = win.webContents;
  const pollPhone = require('./phone.cjs').phoneSession(win,bridge,allowed);
  let destroyed=false, timer, busy=false, current='', loaded='', retryAt=0, lastTitle='';
  wc.on('page-title-updated', e=>e.preventDefault());
  function getCover(v,id) {
    current = v?.cover && typeof v.cover==='string' ? String(id)+'\n'+v.cover : '';
    if (!current || current===loaded || busy || Date.now()<retryAt) return;
    const token=current;
    busy=true;
    retryAt=Date.now()+500;
    pixelsOf(wc,v.cover).then(pixels => {
      if (!destroyed && current===token && pixels && bridge.cover(id,pixels)) loaded=token;
    }).catch(()=>{}).finally(()=>{ busy=false; });
  }
  async function step() {
    station();
    let v=null;
    try {
      if (allowed(wc.getURL()) && !wc.isLoadingMainFrame()) v=await wc.executeJavaScript(bridge.connected ? DELAYED : SNAPSHOT);
    } catch {}
    if (destroyed) return;
    const id=bridge.update(v);
    getCover(v,id);
    void pollPhone();
    const name=[clean(v?.title),clean(v?.artist)].filter(Boolean).join(' · ');
    const status = !v ? '等待 GD 网页' : !name ? '请选歌' : !v.playing ? '已暂停' :
      v.original ? '歌词同步中' : '等待歌词';
    const link = bridge.connected ? (bridge.wktt ? '游戏已连接 · WKTT' : '游戏已连接') : '等待游戏';
    const title = [name,appName,link,status].filter(Boolean).join('   |   ');
    if (lastTitle!==title || win.getTitle()!==title) { win.setTitle(title); lastTitle=title; }
    onStatus({name,link,status,boost:v?.boost===4,cover:!!current && loaded===current});
    timer=setTimeout(step,125);
  }
  win.once('closed', () => { destroyed=true; clearTimeout(timer); bridge.stop(); });
  bridge.connect();
  step();
}
module.exports = {SITE,allowed,follow,pixelsOf,SNAPSHOT};
