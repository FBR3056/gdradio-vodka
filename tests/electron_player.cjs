// Run with Electron. Both the GD document and PNG are generated locally.
const assert=require('node:assert/strict');
const {app,session,BrowserWindow,nativeImage}=require('electron');
const {allowed,SITE,SNAPSHOT,pixelsOf,follow}=require('../player/page.cjs');
const {Bridge,SIDE}=require('../player/bridge.cjs');
const events=require('node:events');
const net=require('node:net');
const path=require('node:path');
const os=require('node:os');
const tick=ms=>new Promise(r=>setTimeout(r,ms));
const addr=process.platform==='win32' ? '\\\\.\\pipe\\gd-test-'+process.pid :
  path.join(os.tmpdir(),'gd-test-'+process.pid+'.sock');
const FIXTURE='<!doctype html><meta charset="UTF-8"><img id="music-cover" width="180" height="180" src="/cover.png"><script>'+
  'var musicList=[{item:[{id:1,name:"海岸",artist:"测试甲"},{id:2,name:"山间",artist:"测试乙"}]}];'+
  'var mkPlayer={lyrictitle:true,desktoplyrics:true};var rem={playlist:0,playid:0,lyric:{1:"测试行甲",2:"测试行乙"},audio:[{currentTime:1.5,currentSrc:"mock",paused:false}]};'+
  'navigator.mediaSession.metadata=new MediaMetadata({title:"测试行甲"});</script>';
const server=net.createServer();
async function run() {
  await app.whenReady();
  const sn=session.fromPartition('gd-test');
  const png=nativeImage.createFromBitmap(Buffer.from([12,34,56,255]),{width:1,height:1}).toPNG();
  sn.protocol.handle('https', req=>{
    if (req.url===SITE+'/') return new Response(FIXTURE,{headers:{'Content-Type':'text/html; charset=utf-8'}});
    if (req.url.endsWith('/cover.png')) return new Response(png,{headers:{'Content-Type':'image/png'}});
    return new Response('',{status:404});
  });
  const win=new BrowserWindow({width:960,height:600,show:true,webPreferences:{sandbox:true,contextIsolation:true,
    backgroundThrottling:false,session:sn,nodeIntegration:false}});
  const wc=win.webContents;
  assert(!allowed('https://music.gdstudio.org.attacker.invalid/'));
  await wc.loadURL(SITE+'/');
  const v=await wc.executeJavaScript(SNAPSHOT);
  assert.equal(v.title,'海岸');
  assert.equal(v.original,'测试行甲');
  assert.equal(await wc.executeJavaScript('navigator.mediaSession.metadata.title'),'海岸');
  const cover=await pixelsOf(wc,v.cover);
  assert.equal(cover.length,SIDE*SIDE*4);
  assert.deepEqual(Array.from(cover.subarray(0,4)),[12,34,56,255]);
  server.listen(addr);
  await events.once(server,'listening');
  const conn=events.once(server,'connection');
  const bridge=new Bridge(addr);
  let last,raw=Buffer.alloc(0);
  follow(win,bridge,v=>{last=v;});
  const [peer]=await conn;
  peer.on('data',d=>{raw=Buffer.concat([raw,d]);});
  const wait=async fn=>{for(let i=0;i<70;i++){if(fn())return; await tick(50);}throw Error('Timeout '+fn+' '+JSON.stringify(last))};
  await wait(()=>last?.cover && raw.length>102400);
  assert(last.name.includes('海岸') && last.status==='歌词同步中');
  assert(raw.includes(Buffer.from('海岸\t测试甲\t测试行甲\t\t测试行乙')));
  assert.equal(raw[4],84); assert.equal(raw[raw.readUInt32LE(0)+8],65);
  await wc.executeJavaScript('rem.audio[0].currentTime=2.5;document.title="测试行乙"');
  await wait(()=>raw.includes(Buffer.from('海岸\t测试甲\t测试行乙')));
  assert(win.getTitle().includes('海岸')&&!win.getTitle().includes('测试行乙'));
  await wc.executeJavaScript('rem.playid=1;rem.lyric={1:"第三行"}');
  await wait(()=>raw.includes(Buffer.from('山间\t测试乙\t第三行')));
  assert(!bridge.cover(1,cover));
  assert.equal(await wc.executeJavaScript('navigator.mediaSession.metadata.title'),'山间');
  await wc.executeJavaScript('rem.audio[0].paused=true');
  await wait(()=>last.status==='已暂停');
  // GD commonly uses cross-origin art. Exercise the visible-image fallback
  // with a local response tagged to a second synthetic origin.
  win.hide();
  const url='https://images.example.invalid/cover.png';
  await wc.executeJavaScript('document.getElementById("music-cover").src="'+url+'"');
  await wait(()=>last.status==='已暂停');
  await tick(250);
  const sample=await pixelsOf(wc,url);
  assert.equal(sample?.length,SIDE*SIDE*4);
  const i=(SIDE*80+80)*4;
  assert.deepEqual(Array.from(sample.subarray(i,i+4)),[12,34,56,255]);
  console.log('PASS visible cross-origin cover in background window');
  peer.destroy();
  server.close();
  win.destroy();
  console.log('PASS Electron GD fixture, cover, SMTC tags, song switch, pause, pipe frames');
}
const guard=setTimeout(()=>app.exit(9),19000);
run().then(()=>{clearTimeout(guard);app.exit(0);},e=>{console.error(e);app.exit(1);});
