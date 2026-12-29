'use strict';
const net = require('node:net');
const PIPE = '\\\\.\\pipe\\GDRadio-VODKA-v4';
const SIDE = 160;
const clean = v => typeof v === 'string' ?
  Array.from(v.slice(0, 512).replace(/[\x00-\x1f\x7f-\x9f\u202a-\u202e\u2066-\u2069]/g, ' ')).slice(0,120).join('').trim() : '';

function frame(id, body, playing, wktt=false) {
  const art = Buffer.isBuffer(body);
  const payload = art ? body : Buffer.from(body);
  if (art && payload.length !== SIDE*SIDE*4) throw Error('Bad cover dimensions');
  const header = Buffer.alloc(art ? 9 : 10);
  header.writeUInt32LE(header.length - 4 + payload.length, 0);
  header[4] = art ? 65 : 84;
  header.writeUInt32LE(id, 5);
  if (!art) header[9] = (playing === true ? 1 : 0) | (wktt ? 2 : 0);
  return Buffer.concat([header,payload]);
}

class Bridge {
  constructor(address = PIPE) {
    this.address = address;
    this.id = 0;
    this.key = '';
    this.connected = false;
    this.last = 0;
    this.text = null;
    this.art = null;
    this.wktt = false;
    this.stopped = false;
  }
  connect() {
    if (this.stopped || this.socket) return;
    const s = this.socket = net.createConnection(this.address);
    s.once('connect', () => {
      this.wktt = false;
      if (this.text) this.text[9] &= 1;
      this.connected = true;
      this.onConnection?.(true);
      if (this.text) this.send(this.text);
      if (this.art) this.send(this.art);
    });
    s.on('error', () => s.destroy());
    s.once('close', () => {
      this.socket = null;
      const wasConnected=this.connected;
      this.connected = false;
      // Failed reconnect attempts must not extend the game-exit grace period.
      if (wasConnected) this.onConnection?.(false);
      if (!this.stopped) this.retry = setTimeout(() => this.connect(), 1000);
    });
    // One command per line. Keep a bounded serial queue across packet splits.
    let tail='', queue=Promise.resolve(), pending=0;
    s.setEncoding('utf8');
    s.on('data',chunk=>{
      tail+=chunk;
      if (tail.length>8192) return s.destroy();
      const commands=tail.split('\n');
      tail=commands.pop();
      for (const line of commands) {
        if (line.length>512 || ++pending>16) return s.destroy();
        queue=queue.then(()=>this.onCommand?.(line,s))
          .catch(()=>s.destroy()).finally(()=>{pending--;});
      }
      if (tail.length>512) s.destroy();
    });
  }
  send(bytes) {
    if (!this.connected || this.socket.destroyed) return;
    if (this.socket.writableLength > 262144) return this.socket.destroy();
    this.socket.write(bytes);
  }
  update(data, now = Date.now()) {
    const v = data || {};
    const fields = [v.title,v.artist,v.original,v.translation,v.next].map(clean);
    const key = fields[0] && JSON.stringify([fields[0],fields[1],
      typeof v.trackKey === 'string' ? v.trackKey.slice(0,1536) : '']);
    if (key !== this.key) {
      this.id = (this.id+1) >>> 0 || 1;
      this.key = key;
      this.art = null;
    }
    const next = frame(key ? this.id : 0, fields.join('\t'), !!key && v.playing === true, this.wktt);
    if (!this.text?.equals(next) || now-this.last >= 750) {
      this.text = next;
      this.last = now;
      this.send(next);
    }
    return this.id;
  }
  cover(id, pixels) {
    if (!this.key || this.id !== id || !Buffer.isBuffer(pixels) ||
        pixels.length !== SIDE*SIDE*4) return false;
    this.art = frame(id, pixels);
    this.send(this.art);
    return true;
  }
  stop() {
    this.stopped = true;
    clearTimeout(this.retry);
    this.socket?.destroy();
  }
}
module.exports = { Bridge, clean, SIDE, frame };
