'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const {decode, phoneSession, replyFrame, statusFrame} = require('../player/phone.cjs');

function read(frame) {
  assert.equal(frame.readUInt32LE(0), frame.length - 4);
  return frame.subarray(4).toString('utf8').split('\t');
}

test('Phone accepts only known operations, bounded ids, positions and page tokens', () => {
  for (const op of ['prev','play','pause','next','show','mode','resume']) {
    assert.deepEqual(decode('1\t'+op), {id:1, op});
  }
  assert.deepEqual(decode('3\tfavorite\tabc.1'), {id:3,op:'favorite',token:'abc.1'});
  assert.deepEqual(decode('2\tsearch\t 甲 乙 '), {id:2,op:'search',query:'甲 乙'});
  assert.deepEqual(decode('3\tlist\tsongs\t15\tA-1'), {
    id:3, op:'list', kind:'songs', offset:15, key:'A-1'
  });
  assert.equal(decode('4\tvolume\t130').value, 100);
  assert.equal(decode('999999999\tseek\t999999').value, 604800);
  for (const line of [
    '1\tfavorite', '1\tfavorite\tx/y', '2\tmode\t1', '0\tplay', '1.1\tshow', '1000000000\tpause', '1\tplay\textra', '2\tstatus',
    '2\tvolume\t-10', '2\tseek\t2.2', '3\tsearch\t  ', '4\tsearch\ta\tb',
    '4\tlist\tsongs\t10', '4\tlist\tqueue\t0\tkey', '4\tlist\tunknown\t0',
    '4\tlist\tfavorites\t-1', '4\tlist\tresults\t1000000',
    '5\tselect\tfile:///path', '5\tselect\t'+'x'.repeat(31)
  ]) assert.equal(decode(line), null, line);
});

test('Phone byte lengths, prompt priority, sanitization and loading states', () => {
  assert.deepEqual(read(statusFrame()), ['P0','0','0','0','0','0','','0']);
  assert.deepEqual(read(statusFrame({ready:true,prompt:true,position:-1,duration:Infinity,volume:173})),
    ['P2','0','0','100','0','0','','0']);
  assert.deepEqual(read(statusFrame({ready:true,mode:1,favorite:true,token:'abc_1',resumeAt:79.3})),
    ['P1','0','0','0','1','1','abc_1','79']);
  assert.deepEqual(read(replyFrame(4,{ok:true,notice:'随机播放'})), ['R4','1','随机播放','0','0']);
  assert.deepEqual(read(replyFrame(7,{ready:true,loading:true})), ['R7','2','','0','0']);
  assert.deepEqual(read(replyFrame(8,{error:'未\t连接\n'})), ['R8','0','未 连接','0','0']);
  const stale=read(replyFrame(9,{ready:true,total:5,offset:5,items:[{key:'test'}]}));
  assert.equal(stale[1],'0');
  assert.deepEqual(stale.slice(3),['0','0']);
});

test('No page gestures on polling or browsing, no stale replies after reconnect', async () => {
  const calls=[], sent=[];
  const oldSocket={destroyed:false};
  const bridge={socket:oldSocket, connected:true, send:frame=>sent.push(read(frame))};
  const wc={
    getURL:()=>'allowed', isDestroyed:()=>false, isLoadingMainFrame:()=>false,
    executeJavaScript:async (_,gesture)=>{ calls.push(gesture); return {ready:true}; }
  };
  const poll=phoneSession({webContents:wc},bridge,url=>url==='allowed');
  await poll();
  await bridge.onCommand('1\tlist\tqueue\t0',oldSocket);
  await bridge.onCommand('2\tpause',oldSocket);
  assert.deepEqual(calls,[false,false,true]);
  assert.deepEqual(sent.map(packet=>packet[0]),['P1','R1','R2']);
  wc.getURL=()=>'other';
  await bridge.onCommand('3\tnext',oldSocket);
  assert.equal(calls.length,3);
  assert.deepEqual(sent.at(-1).slice(0,2),['R3','0']);
  wc.getURL=()=>'allowed';
  const pending=bridge.onCommand('4\tplay',oldSocket);
  bridge.socket={destroyed:false};
  await pending;
  await bridge.onCommand('5\tplay',oldSocket);
  assert.equal(calls.length,4);
  assert.equal(sent.length,4);
});
