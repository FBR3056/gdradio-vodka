'use strict';
const {app,dialog,BrowserWindow,Menu} = require('electron');
const {installer} = require('./install.cjs');
const {customize,readNames} = require('./customize.cjs');
const {Bridge} = require('./bridge.cjs');
const {SITE,allowed,follow} = require('./page.cjs');
const path=require('node:path');
const fs=require('node:fs');
const installed = !fs.existsSync(path.resolve(__dirname,'../Setup.ps1')) &&
  path.basename(path.dirname(process.execPath)).toLowerCase()==='gdplayer';
const gameLaunch = process.argv.includes('--gd-game');
let quitting=false;
app.on('before-quit',()=>{quitting=true;});

app.setName('GDRadio');
app.setAppUserModelId('GDRadio');
let win, setup;
async function start() {
  setup=installed ? { root:()=>path.dirname(path.dirname(process.execPath)) } : installer({app,dialog,customize});
  if (installed && !gameLaunch && process.argv.includes('--gd-settings')) {
    await customize(setup.root());
    return app.quit();
  }
  if (!installed && !await setup.install()) return app.quit();
  const logo=path.join(setup.root(),'ViceWaveStation','app.png');
  let names={stationName:'GDStudio',appName:'GDStudio'};
  try { names=readNames(setup.root()); } catch { /* Missing artwork shouldn't stop playback. */ }
  win=new BrowserWindow({
    show:!gameLaunch,title:names.appName,icon:logo,width:1160,height:770,minWidth:850,minHeight:570,
    backgroundColor:'#171921',webPreferences:{
      nodeIntegration:false, sandbox:true, contextIsolation:true, webSecurity:true,
      backgroundThrottling:false, partition:'persist:gd-radio', webviewTag:false
    }
  });
  const wc=win.webContents;
  const bridge=new Bridge();
  if (gameLaunch) {
    // A transient mod reload shouldn't cause duplicate players or lose the queue.
    wc.setAudioMuted(true);
    let exitTimer=setTimeout(()=>app.quit(),30000);
    bridge.onConnection=linked=>{
      clearTimeout(exitTimer);
      if (!linked) {
        if (!wc.isDestroyed()) wc.setAudioMuted(true);
        exitTimer=setTimeout(()=>app.quit(),6000);
      } else if (!wc.isDestroyed()) wc.setAudioMuted(false);
    };
    win.on('close',event=>{
      if (!quitting && bridge.connected) {
        event.preventDefault();
        win.hide();
      }
    });
    wc.on('will-prevent-unload',event=>{ if (quitting) event.preventDefault(); });
    win.on('closed',()=>clearTimeout(exitTimer));
  }
  wc.setWindowOpenHandler(()=>({action:'deny'}));
  for (const event of ['will-navigate','will-redirect']) {
    wc.on(event,(e,url)=>{ if ((e.isMainFrame ?? true) && !allowed(e.url || url)) e.preventDefault(); });
  }
  wc.session.setPermissionRequestHandler((_wc,_p,done)=>done(false));
  wc.session.setPermissionCheckHandler(()=>false);
  wc.session.on('will-download',event=>event.preventDefault());
  wc.session.webRequest.onBeforeRequest({urls:['ws://127.0.0.1/*','ws://localhost/*']},
    (_d,done)=>done({cancel:true}));
  let state={},busy=false;
  function info() {
    const gain=state.boost?'高档混音，网页增益 +4 dB':'高档混音，使用网页原音量';
    const cover=state.cover?'封面已就绪':'暂无封面，使用台标';
    dialog.showMessageBox(win,{title:names.stationName+'  ·  原生混音',message:state.name || '在 GD 音乐台选择一首歌',
      detail:[state.link,state.status,cover,gain,'','在 VODKA 中启用模组，上车后选择 '+names.stationName+'。','Ctrl + Alt + I  查看游戏状态     Ctrl + Alt + L  隐藏或显示提示',
        '',setup.root()].filter(s=>s!==undefined).join('\n')});
  }
  async function manage(fn) {
    if (busy) return;
    busy=true;
    try { await fn(); } catch(e) { dialog.showErrorBox('GDStudio',e.message); } finally { busy=false; }
  }
  async function open() {
    try { await wc.loadURL(SITE+'/'); }
    catch (e) {
      if (wc.isDestroyed() || e.code==='ERR_ABORTED') return;
      if (gameLaunch && !win.isVisible()) {
        setTimeout(()=>{ if (!wc.isDestroyed() && !win.isVisible()) open(); },15000);
        return;
      }
      const a=await dialog.showMessageBox(win,{type:'warning',message:'暂时无法打开 GD 音乐台',
        detail:'请检查网络连接和网站可用性。可按 Ctrl + R 重新打开。\n'+e.message,
        buttons:['重试','稍后再试'],cancelId:1});
      if (!a.response && !wc.isDestroyed()) open();
    }
  }
  Menu.setApplicationMenu(Menu.buildFromTemplate([
    {label:'GDStudio',submenu:[
      {label:'个性化…',click:()=>manage(()=>customize(setup.root(),win))},
      {label:'播放与连接状态',accelerator:'Ctrl+I',click:info},
      {label:'重新打开音乐台',accelerator:'Ctrl+R',click:open},
      {type:'separator'},
      ...(!installed ? [{label:'选择 VODKA 目录…',click:()=>manage(()=>setup.install(true))},
      {label:'卸载并还原…',click:()=>manage(setup.remove)}] : []),
      {type:'separator'},{label:gameLaunch?'收起音乐台':'退出',click:()=>gameLaunch ? win.hide() : app.quit()}]},
    {label:'编辑',submenu:[{label:'撤销',role:'undo'},{label:'剪切',role:'cut'},
      {label:'复制',role:'copy'},{label:'粘贴',role:'paste'},{label:'全选',role:'selectAll'}]},
    {label:'连接状态',click:info}
  ]));
  follow(win,bridge,v=>{state=v;}, setup.root, names.appName);
  await open();
}

if (!app.requestSingleInstanceLock()) app.quit();
else {
  app.on('second-instance',(_event,argv)=>{
    if (argv.includes('--gd-game')) return;
    if (!win || win.isDestroyed()) return;
    if (argv.includes('--gd-settings') && setup) {
      customize(setup.root(),win.isVisible()?win:undefined).catch(e=>dialog.showErrorBox('GDStudio',e.message));
      return;
    }
    if (win.isMinimized()) win.restore();
    win.show();
    win.focus();
  });
  app.on('window-all-closed',()=>app.quit());
  app.whenReady().then(start).catch(e=>{dialog.showErrorBox('GDStudio',e.message);app.quit();});
}
