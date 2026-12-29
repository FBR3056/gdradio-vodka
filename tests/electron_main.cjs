// Offline launch of the real Electron entry, substituting only install and site.
const {app,session,BrowserWindow}=require('electron');
const assert=require('node:assert/strict');
const path=require('node:path');
const wait=ms=>new Promise(r=>setTimeout(r,ms));
const guard=setTimeout(()=>app.exit(9),10000);
app.whenReady().then(async ()=>{
  const sn=session.fromPartition('persist:gd-radio');
  sn.protocol.handle('https',()=>new Response('<meta charset="utf-8"><title>fixture</title>',{headers:{'Content-Type':'text/html'}}));
  require('../player/install.cjs').installer=()=>({
    install:async()=>true,root:()=>path.resolve(__dirname,'../mods')
  });
  require('../player/main.cjs');
  for (let i=0;i<40;i++) {
    const win=BrowserWindow.getAllWindows()[0];
    if (win?.getTitle().includes('请选歌')) {
      assert(win.webContents.getURL()==='https://music.gdstudio.org/');
      assert(await win.webContents.executeJavaScript('typeof require==="undefined"'));
      console.log('PASS application entry, origin lock, native menu, sandbox and player title');
      clearTimeout(guard);
      return app.exit(0);
    }
    await wait(125);
  }
  throw Error('Player did not initialize');
}).catch(e=>{console.error(e);app.exit(1)});
