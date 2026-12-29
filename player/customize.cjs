'use strict';
const fs = require('node:fs');
const path = require('node:path');
const {pathToFileURL} = require('node:url');
const {randomUUID} = require('node:crypto');
const MAX = 5*1024*1024;
const png = Buffer.from('89504e470d0a1a0a','hex');
const defaults = 'GDStudio';
const limits = {station:12,app:8};
const labels = {station:'电台名称',app:'应用名称'};
const names = {station:'logo.png',app:'app.png'};
const asURL = image => 'data:image/png;base64,'+image.toString('base64');

function checkedName(value,kind) {
  const limit=limits[kind];
  const name=typeof value==='string' ? value.normalize('NFC').trim() : '';
  if (!name || Array.from(name).length>limit)
    throw Error(labels[kind]+'需为 1 至 '+limit+' 个字符。');
  if (!/^[\p{L}\p{N}\p{M} .·_&-]+$/u.test(name) || !/[\p{L}\p{N}]/u.test(name))
    throw Error(labels[kind]+'需含文字或数字，可使用空格和 . · _ - &。');
  return name;
}

// Bound the decoded surface before handing the file to Chromium.
function dimensions(data) {
  if (data.length>=33 && data.subarray(0,8).equals(png) && data.readUInt32BE(8)===13 &&
      data.toString('latin1',12,16)==='IHDR') {
    for(let i=33;i+12<=data.length; i+=12+data.readUInt32BE(i)) {
      const token=data.toString('latin1',i+4,i+8);
      if (token==='acTL') throw Error('请使用静态 PNG 或 JPG 图片。');
      if (token==='IDAT') break;
    }
    return [data.readUInt32BE(16),data.readUInt32BE(20)];
  }
  if (data.length>4 && data.readUInt16BE(0)===0xffd8) {
    let i=2;
    while (i+3<data.length && data[i]===255) {
      while (data[i]===255) i++;
      const marker=data[i++];
      if (marker===0xda || marker===0xd9 || i+2>data.length) break;
      const size=data.readUInt16BE(i);
      if (size<2 || i+size>data.length) break;
      if ([0xc0,0xc1,0xc2].includes(marker) && size>=8)
        return [data.readUInt16BE(i+5),data.readUInt16BE(i+3)];
      i+=size;
    }
  }
  throw Error('图片无法读取，请选择 PNG 或 JPG。');
}

function normalize(data,nativeImage) {
  if (!Buffer.isBuffer(data) || data.length>MAX) throw Error('图片不能超过 5 MB。');
  const [width,height]=dimensions(data);
  if (width!==height || width<256 || width>2048)
    throw Error('请选择正方形图片，边长 256 至 2048 像素。');
  const image=nativeImage.createFromBuffer(data);
  if (image.isEmpty() || image.getSize().width!==width || image.getSize().height!==height)
    throw Error('图片损坏，请换一张。');
  const out=image.resize({width:256,height:256,quality:'best'}).toPNG();
  if (!out.length || out.length>MAX) throw Error('无法生成图标，请换一张。');
  return out;
}

function read(file,limit,optional=false) {
  const stat=fs.lstatSync(file,{throwIfNoEntry:false});
  if (!stat && optional) return null;
  if (!stat?.isFile() || stat.isSymbolicLink()) throw Error('请选择普通文件，或用安装器修复缺失文件。');
  if (stat.size>limit) throw Error(limit===MAX?'图片不能超过 5 MB。':'电台配置文件过大。');
  return fs.readFileSync(file);
}
function stationFolder(root) {
  const folder=path.join(root,'ViceWaveStation');
  const stat=fs.lstatSync(folder,{throwIfNoEntry:false});
  if (!stat?.isDirectory() || stat.isSymbolicLink()) throw Error('找不到电台目录，请先更新或修复安装。');
  return folder;
}
function readNames(root) {
  const data=read(path.join(stationFolder(root),'station.ini'),16384,true)?.toString('utf8')||'';
  const name=(key,kind)=>{
    try { return checkedName(data.match(new RegExp('^\\s*'+key+'=([^\\r\\n]*)','mi'))?.[1],kind); }
    catch { return defaults; }
  };
  return {stationName:name('Name','station'),appName:name('AppName','app')};
}

// Stage all files in their destination directory. A sharing violation or
// failure during replacement restores files already changed in this save.
function replaceFiles(folder,changes) {
  const pending=[];
  const id=randomUUID();
  try {
    for (const [name,bytes] of changes) {
      const file=path.join(folder,name);
      const old=read(file,name==='station.ini'?16384:MAX,true);
      if (old?.equals(bytes)) continue;
      const temp=file+'.'+id+'.tmp';
      fs.writeFileSync(temp,bytes,{flag:'wx'});
      pending.push({file,temp,old,backup:file+'.'+id+'.bak'});
    }
    for (const change of pending) {
      if (change.old) {
        fs.renameSync(change.file,change.backup);
        change.moved=true;
      }
      fs.renameSync(change.temp,change.file);
      change.saved=true;
    }
  } catch (error) {
    let incomplete=false;
    for (const change of pending.reverse()) {
      try {
        if (change.saved) fs.unlinkSync(change.file);
        if (change.moved) fs.renameSync(change.backup,change.file);
      } catch { incomplete=true; }
    }
    if (incomplete) throw Error('写入中断，原文件备份保留在 ViceWaveStation 的 .bak 文件中。');
    throw error;
  } finally {
    for (const {temp} of pending) { try { fs.unlinkSync(temp); } catch {} }
  }
  for (const {backup,moved} of pending) if (moved) { try { fs.unlinkSync(backup); } catch {} }
}

function editor(root,nativeImage) {
  const folder=stationFolder(root);
  const standard=read(path.join(__dirname,'default.png'),MAX);
  const allowed = new Map([[asURL(standard),standard]]);
  const initial=readNames(root);
  initial.defaultLogo=asURL(standard);
  const selected={};
  for (const [kind,file] of Object.entries(names)) {
    let url=initial.defaultLogo;
    const data=read(path.join(folder,file),MAX,true);
    if (data && !data.equals(standard)) {
      try {
        const image=normalize(data,nativeImage);
        url=asURL(image);
        allowed.set(url,image);
      } catch { /* A damaged icon can be replaced with the bundled image. */ }
    }
    initial[kind+'Logo']=url;
  }
  return {
    load:()=>({...initial}),
    pick(kind,file) {
      if (!Object.hasOwn(names,kind)) throw Error('未知图标。');
      const image=normalize(read(file,MAX),nativeImage);
      selected[kind]=image;
      return asURL(image);
    },
    save(values) {
      if (stationFolder(root)!==folder) throw Error('安装位置已改变，请重新打开设置。');
      const station=checkedName(values?.stationName,'station');
      const app=checkedName(values?.appName,'app');
      const changes=[];
      for (const [kind,file] of Object.entries(names)) {
        const url=values[kind+'Logo'];
        const image=allowed.get(url) || (selected[kind] && asURL(selected[kind])===url && selected[kind]);
        if (!image) throw Error('请重新选择图标。');
        changes.push([file,image]);
      }
      const previous=read(path.join(folder,'station.ini'),16384,true)?.toString('utf8')||'';
      const extra=previous.replace(/^\uFEFF/,'').split(/\r?\n/).filter(line=>line.trim() && !/^\s*(AppName|Name)=/i.test(line));
      changes.push(['station.ini',Buffer.from(['Name='+station,'AppName='+app,...extra,''].join('\r\n'))]);
      replaceFiles(folder,changes);
      return true;
    }
  };
}

let active;
async function customize(root,parent) {
  if (active && !active.isDestroyed()) { active.show(); active.focus(); return; }
  const {BrowserWindow,dialog,ipcMain,nativeImage}=require('electron');
  const config=editor(root,nativeImage);
  const win=active=new BrowserWindow({title:'GDStudio · 个性化',backgroundColor:'#12121b',
    width:900,height:680,minWidth:760,minHeight:600,useContentSize:true,
    icon:path.join(__dirname,'default.png'),show:false,parent,modal:!!parent,
    webPreferences:{preload:path.join(__dirname,'settings-preload.cjs'),partition:'gd-studio-settings',
      nodeIntegration:false,contextIsolation:true,sandbox:true,webviewTag:false,webSecurity:true}});
  win.removeMenu();
  const wc=win.webContents;
  wc.setWindowOpenHandler(()=>({action:'deny'}));
  wc.on('will-navigate',event=>event.preventDefault());
  const url=pathToFileURL(path.join(__dirname,'settings.html')).href;
  const channel='gd-studio:settings';
  let picking=false;
  ipcMain.handle(channel,async(event,op,value)=>{
    try {
      if (event.sender!==wc || !event.senderFrame || event.senderFrame!==wc.mainFrame || event.senderFrame.url!==url)
        return {error:'无效的设置窗口。'};
      if (op==='load') return {value:config.load()};
      if (op==='pick' && !picking && Object.hasOwn(names,value)) {
        picking=true;
        try {
          const answer=await dialog.showOpenDialog(win,{title:value==='app'?'选择应用图标':'选择电台台标',
            properties:['openFile'],filters:[{name:'PNG / JPEG',extensions:['png','jpg','jpeg']}]});
          return {value:answer.canceled || !answer.filePaths.length?null:config.pick(value,answer.filePaths[0])};
        } finally { picking=false; }
      }
      if (op==='cancel' || (op==='save' && !picking)) {
        if (op==='save') config.save(value);
        setImmediate(()=>{ if (!win.isDestroyed()) win.close(); });
        return {value:true};
      }
      return {error:'请先完成当前操作。'};
    } catch (e) {
      return {error:e.code?'无法读写文件，请检查安装目录和文件权限。':e.message};
    }
  });
  const closed=new Promise(resolve=>win.once('closed',()=>{
    ipcMain.removeHandler(channel);
    active=null;
    resolve();
  }));
  try {
    await win.loadURL(url);
    if (!win.isDestroyed()) win.show();
    await closed;
  } catch (error) {
    if (!win.isDestroyed()) win.destroy();
    throw error;
  }
}
module.exports={checkedName,dimensions,normalize,editor,readNames,customize};
