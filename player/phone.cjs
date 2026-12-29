'use strict';
const fs = require('node:fs');
const path = require('node:path');
const {clean} = require('./bridge.cjs');
const adapter = fs.readFileSync(path.join(__dirname, 'phone-page.js'), 'utf8');
const resumeAdapter = fs.readFileSync(path.join(__dirname, 'resume-page.js'), 'utf8');
const kinds = ['queue', 'history', 'favorites', 'playlists', 'songs', 'results'];
const validKey = key => typeof key === 'string' && /^[\w:.~-]{1,30}$/.test(key);
const uint = (n, limit=1000000) => Number.isFinite(n) ? Math.min(limit, Math.max(0, Math.floor(n))) : 0;

function decode(line) {
  const [seq, op, arg, value, key, ...rest] = line.split('\t');
  if (!/^[1-9]\d{0,8}$/.test(seq) || rest.length) return null;
  const id = Number(seq);
  switch (op) {
    case 'play': case 'pause': case 'prev': case 'next': case 'show': case 'mode': case 'resume':
      return arg === undefined ? {id, op} : null;
    case 'volume': case 'seek':
      return /^\d{1,6}$/.test(arg) && value === undefined ?
        {id, op, value:uint(Number(arg), op==='volume' ? 100 : 604800)} : null;
    case 'favorite':
      return validKey(arg) && value === undefined ? {id, op, token:arg} : null;
    case 'select':
      return validKey(arg) && value === undefined ? {id, op, key:arg} : null;
    case 'search':
      if (!arg || value !== undefined || arg.length>128 || !clean(arg)) return null;
      return {id, op, query:clean(arg)};
    case 'list':
      if (!kinds.includes(arg) || !/^\d{1,6}$/.test(value)) return null;
      if (arg==='songs' ? !validKey(key) : key !== undefined) return null;
      return {id, op, kind:arg, offset:Number(value), key};
    default: return null;
  }
}

function packet(text) {
  const payload = Buffer.from(text);
  const header = Buffer.alloc(4);
  header.writeUInt32LE(payload.length);
  return Buffer.concat([header, payload]);
}
function statusFrame(status) {
  return packet(['P'+(status?.prompt ? 2 : status?.ready ? 1 : 0), uint(status?.position,604800),
    uint(status?.duration,604800), uint(status?.volume,100),
    [1,2,3,4].includes(status?.mode) ? status.mode : 0, status?.favorite === true ? 1 : 0,
    validKey(status?.token) ? status.token : '', uint(status?.resumeAt,604800)].join('\t'));
}
function replyFrame(id, result) {
  const rows = Array.isArray(result?.items) ? result.items.slice(0,5) : [];
  const ok = result && !result.error && (result.ok === true || result.ready === true);
  const fields = ['R'+id, result?.loading ? 2 : ok ? 1 : 0,
    clean(result?.error || (ok && result?.notice) || ''),uint(result?.total),uint(result?.offset)];
  for (const row of rows) {
    if (validKey(row?.key)) fields.push(row.key, row.active ? 1 : 0, clean(row.title), clean(row.artist));
  }
  if (fields[4]+(fields.length-5)/4>fields[3]) {
    return packet(['R'+id,0,'列表已变，请刷新',0,0].join('\t'));
  }
  return packet(fields.join('\t'));
}

// Evaluate only a fixed adapter in GD's top-level page. Arguments enter as
// serialized data. Polls carry no user gesture; only explicit controls do.
function phoneSession(win, bridge, allowed) {
  const wc=win.webContents;
  let nextPoll=0;
  const execute = async command => {
    if (wc.isDestroyed() || !allowed(wc.getURL()) || wc.isLoadingMainFrame()) return null;
    const script='(' + resumeAdapter + '\n)(' + JSON.stringify(command) + ',(' + adapter + '\n))';
    const gesture=command.op!=='status' && command.op!=='list' && command.op!=='resume';
    let timer;
    try {
      const timeout=new Promise(resolve=>{timer=setTimeout(()=>resolve(null),4500);});
      return await Promise.race([wc.executeJavaScript(script,gesture),timeout]);
    } catch {
      return null;
    } finally {
      clearTimeout(timer);
    }
  };
  bridge.onCommand=async (line, socket)=>{
    const command=decode(line);
    if (!command || socket !== bridge.socket) return;
    let result;
    if (command.op==='show') {
      if (!win.isDestroyed()) {
        win.show();
        win.focus();
        result={ok:true};
      }
    } else {
      result=await execute(command);
    }
    if (socket!==bridge.socket || socket.destroyed) return;
    bridge.send(replyFrame(command.id, result || {error:'网页未就绪'}));
    nextPoll=0;
  };
  let polling=false;
  return async function poll() {
    if (polling || !bridge.connected || Date.now()<nextPoll) return;
    polling=true;
    const socket=bridge.socket;
    nextPoll=Date.now()+500;
    try {
      const status=await execute({op:'status'});
      if (socket===bridge.socket) bridge.send(statusFrame(status));
    } finally {
      polling=false;
    }
  };
}
module.exports={decode,replyFrame,statusFrame,phoneSession};
