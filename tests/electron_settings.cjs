'use strict';
// Exercise the actual local editor, its isolated preload, and PNG/JPEG decoding
// without a site, music or a game installation. Only the file chooser is mocked.
const {app, BrowserWindow, dialog, nativeImage}=require('electron');
const fs=require('node:fs');
const os=require('node:os');
const path=require('node:path');
const assert=require('node:assert/strict');
const {once}=require('node:events');
const {setTimeout:delay}=require('node:timers/promises');
const {customize,editor,readNames,checkedName,normalize}=require('../player/customize.cjs');

async function exercise(root) {
  const dir=path.join(root,'ViceWaveStation');
  fs.cpSync(path.resolve(__dirname,'../mods/ViceWaveStation'),dir,{recursive:true});
  const expected=fs.readFileSync(path.join(dir,'logo.png'));
  const png=nativeImage.createFromBuffer(expected);
  const pick=path.join(root,'车载图标.jpg');
  fs.writeFileSync(pick,png.resize({width:512,height:512}).toJPEG(90));
  const wrong=png.resize({width:257,height:256}).toPNG();
  for (const bytes of [wrong,png.resize({width:255,height:255}).toPNG(),
                        Buffer.alloc(5*1024*1024+1),Buffer.from('not a png')])
    assert.throws(()=>normalize(bytes,nativeImage));
  const oversized=Buffer.from(expected);
  oversized.writeUInt32BE(2049,16);
  oversized.writeUInt32BE(2049,20);
  assert.throws(()=>normalize(oversized,nativeImage),/2048/);
  for (const s of ['换行\nName=aa','    ','九个字符就超长了吧','---','X~r~Y'])
    assert.throws(()=>checkedName(s,'app'));
  const config=editor(root,nativeImage);
  const before=config.load();
  assert.throws(()=>config.save({...before,stationName:'更名',appLogo:'file:///invalid'}));
  assert.deepEqual(readNames(root),{stationName:'GDStudio',appName:'GDStudio'});
  dialog.showOpenDialog=async()=>({filePaths:[pick],canceled:false});
  const open=async()=>{
    const done=customize(root);
    const [win]=BrowserWindow.getAllWindows();
    await once(win,'show');
    const wc=win.webContents;
    const exec=js=>wc.executeJavaScript(js);
    const until=async expr=>{
      for(let n=0;n<80;n++) {
        if (await exec(expr)) return;
        await delay(50);
      }
      throw Error('Editor did not reach '+expr);
    };
    await until('!document.querySelector("#station-name").disabled');
    assert(await exec('typeof require==="undefined" && !!window.studio'));
    return {done,exec,until};
  };
  const first=await open();
  await first.exec('document.querySelector("#station .pick").click()');
  await first.until('!document.querySelector("#save").disabled && document.querySelector("#app img").src!==document.querySelector("#station img").src');
  await first.exec('document.querySelector("#station-name").value="星河电台"; document.querySelector("#app-name").value="海岸夜车";document.querySelector("#save").click()');
  await first.done;
  assert.deepEqual(readNames(root),{stationName:'星河电台',appName:'海岸夜车'});
  const changed=fs.readFileSync(path.join(dir,'logo.png'));
  assert.notDeepEqual(changed,expected);
  assert.deepEqual(nativeImage.createFromBuffer(changed).getSize(),{width:256,height:256});
  assert.deepEqual(fs.readFileSync(path.join(dir,'app.png')),expected);
  const second=await open();
  assert.equal(await second.exec('document.querySelector("#app-name").value'),'海岸夜车');
  await second.exec('document.querySelector("#station .reset").click(); document.querySelector("#save").click()');
  await second.done;
  assert.deepEqual(readNames(root),{stationName:'GDStudio',appName:'海岸夜车'});
  assert.deepEqual(fs.readFileSync(path.join(dir,'logo.png')),expected);
  console.log('PASS editor, isolated IPC, name and image limits, JPEG conversion, save, reopen and independent reset');
}
app.on('window-all-closed',()=>{});
app.whenReady().then(async()=>{
  const root=fs.mkdtempSync(path.join(os.tmpdir(),'gd-settings-'));
  try { await exercise(root); }
  finally { fs.rmSync(root,{recursive:true,force:true}); }
  app.exit(0);
}).catch(e=>{console.error(e);app.exit(1)});
