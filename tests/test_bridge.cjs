'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {spawnSync}=require('node:child_process');
const {EventEmitter}=require('node:events');
const net=require('node:net');
const {Bridge,SIDE,frame}=require('../player/bridge.cjs');
const {statusFrame,replyFrame}=require('../player/phone.cjs');
const {parseResult}=require('../player/install.cjs');

test('PowerShell path output with Unicode and warnings',()=>{
  const dir='D:\\音乐 [1]\\mods';
  assert.equal(parseResult('warning\r\nGDROOT='+Buffer.from(dir).toString('base64')+'\r\n'),dir);
  assert.throws(()=>parseResult('GDROOT=YWJj'));
});
test('Heartbeat and cover caching',()=>{
  const b=new Bridge(),packets=[];
  b.send=d=>packets.push(d);
  const v={title:'一',trackKey:'A',playing:true};
  const first=b.update(v,1);
  b.update(v,200);
  assert.equal(packets.length,1);
  b.update(v,800);
  assert.equal(packets.length,2);
  assert.equal(b.update({...v,original:'二'},850),first);
  assert.equal(b.update({...v,playing:false},860),first);
  assert(b.cover(first,Buffer.alloc(4*SIDE*SIDE)));
  assert(b.art);
  b.update({...v,trackKey:'B'},900);
  assert(!b.art);
  assert(!b.cover(first,Buffer.alloc(4*SIDE*SIDE)));
  assert.throws(()=>frame(1,Buffer.alloc(128)));
});
test('Node to C v4 protocol interleaves phone status, metadata, cover and a full page',()=>{
  const b=new Bridge(), packets=[];
  b.send=d=>packets.push(d);
  b.update({title:'旧',playing:true});
  b.send(statusFrame({prompt:true}));
  b.send(replyFrame(12,{loading:true}));
  const id=b.update({title:'测试标题',artist:'测试\t人',playing:true,original:'字幕一',translation:'字幕二',next:'next'});
  b.send(statusFrame({ready:true,position:72.9,duration:205,volume:82,mode:2,favorite:true,token:"z9.a"}));
  b.cover(id,Buffer.alloc(SIDE*SIDE*4,0x33));
  const items=Array.from({length:6},(_,i)=>({
    title:'标题\t'+(5+i),artist:'演\n唱 '+(5+i),key:'sheet-'+(5+i),active:i===0
  }));
  b.send(replyFrame(13,{ready:true,total:11,offset:5,items}));
  const res=spawnSync('./build/test_protocol',[],{input:Buffer.concat(packets)});
  assert.equal(res.status,0,String(res.error||res.stderr));
});

// Use a process-local pipe double so these tests need neither a running game
// nor a real socket. Electron integration covers splitting UTF-8 byte streams.
function connectedBridge(t) {
  const peer=new EventEmitter();
  peer.setEncoding=enc=>assert.equal(enc,'utf8');
  peer.destroy=()=>{peer.destroyed=true;};
  t.mock.method(net,'createConnection',address=>{
    assert.equal(address,'\\\\.\\pipe\\GDRadio-VODKA-v4');
    return peer;
  });
  const bridge=new Bridge();
  t.after(()=>bridge.stop());
  bridge.connect();
  peer.emit('connect');
  return {peer,bridge};
}
test('Split and coalesced phone commands wait for the previous page operation',async t=>{
  const {bridge,peer}=connectedBridge(t);
  let release;
  const gate=new Promise(resolve=>{release=resolve;});
  const calls=[];
  bridge.onCommand=async (line,socket)=>{
    assert.equal(socket,peer);
    calls.push(line);
    if (calls.length===1) await gate;
  };
  peer.emit('data','1\tsearch\t甲');
  peer.emit('data','乙\n2\tlist\tresults\t0\n3\tpa');
  await new Promise(setImmediate);
  assert.deepEqual(calls,['1\tsearch\t甲乙']);
  release();
  peer.emit('data','use\n');
  await new Promise(setImmediate);
  assert.deepEqual(calls,['1\tsearch\t甲乙','2\tlist\tresults\t0','3\tpause']);
  assert(!peer.destroyed);
});
test('Reject oversized phone input, unterminated commands and excessive queue depth',t=>{
  const repeated='1\tplay\n';
  for (const data of ['x'.repeat(513),'x'.repeat(513)+'\n',repeated.repeat(17),'x'.repeat(8193)]) {
    const {peer}=connectedBridge(t);
    peer.emit('data',data);
    assert.equal(peer.destroyed,true);
  }
});
test('WKTT only after an explicit ViceWave fallback message',()=>{
  const {selectedStation}=require('../player/station.cjs');
  const own='vicewave: a station of its own is on the radio wheel, next to WKTT\n';
  const wktt="vicewave: taking WKTT's place: test\n";
  assert.equal(selectedStation('WKTT'),null);
  assert.equal(selectedStation(own+wktt),true);
  assert.equal(selectedStation(wktt+own),false);
  assert.equal(frame(1,'text',true,true)[9],3);
});
