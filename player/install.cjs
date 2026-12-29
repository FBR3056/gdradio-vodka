'use strict';
const {execFile} = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');
const {promisify} = require('node:util');
const run = promisify(execFile);
const title='GDStudio 2.3.0  ·  VODKA';

function parseResult(output) {
  const line=output.match(/^GDROOT=([A-Za-z0-9+/=]+)\s*$/m);
  if (!line) throw Error('没有收到安装路径。请确认压缩包已完整解压。');
  const dir=Buffer.from(line[1],'base64').toString('utf8');
  if (!/^[A-Za-z]:[\\/]/.test(dir) || dir.includes('\0')) throw Error('安装路径异常。');
  return dir;
}

async function setup(script, dir, mode, execute) {
  const ps=path.join(process.env.SystemRoot,'System32','WindowsPowerShell','v1.0','powershell.exe');
  const args=['-NoLogo','-NoProfile','-NonInteractive','-ExecutionPolicy','Bypass','-File',script,'-Ensure'];
  if (dir) args.push('-ModsPath',dir);
  if (mode==='Uninstall') args.push('-Uninstall');
  else args.push('-Mode',mode);
  try {
    const {stdout}=await execute(ps,args,{cwd:path.dirname(script),windowsHide:true,encoding:'utf8'});
    return {dir:parseResult(stdout),details:stdout.split(/^GDROOT=/m)[0].trim()};
  } catch (e) {
    if (e.code===2) return null;
    throw Error((e.stdout || e.stderr || e.message).trim().slice(-1500));
  }
}

function installer({app,dialog,customize},execute=run) {
  const cfg=path.join(app.getPath('userData'),'vodka.json');
  const script=path.resolve(__dirname,'..','Setup.ps1');
  let saved='';
  try {
    const old=JSON.parse(fs.readFileSync(cfg,'utf8'));
    if (typeof old.dir==='string' && fs.existsSync(path.join(old.dir,'.GDRadio-backup-v1','install.json'))) saved=old.dir;
  } catch {}
  async function choose(update) {
    const answer=await dialog.showOpenDialog({
      title:'选择含 vodka.exe 的文件夹，或 VODKA 实际使用的模组目录',
      buttonLabel:update?'更新此目录':'安装到这里',properties:['openDirectory']
    });
    return answer.filePaths[0] || '';
  }
  async function install(manual=false) {
    for (;;) {
      const location=manual?'下一步请选择 VODKA 目录。':
        saved?'上次安装位置\n'+saved:'将自动查找 VODKA 的模组目录。';
      const editable=!!(saved && !manual && fs.existsSync(path.join(saved,'GDPlayer','GDStudio.exe')));
      const choice=await dialog.showMessageBox({
        type:'info',title,message:'选择安装方式',
        detail:'安装或更新前请退出游戏、VODKA 和旧版播放器。\n\n首次安装会一并安装播放器，缺少 ViceHook 时自动补齐。\n从 2.0 起可直接更新，同版本可修复。更早的版本请先卸载，再选首次安装。\n\n'+location,
        buttons:['首次安装','更新已有版本',...(editable?['个性化']:[]),'取消'],
        defaultId:editable?2:saved?1:0,cancelId:editable?3:2,
        ...(!manual && {checkboxLabel:'手动选择 VODKA 目录'})
      });
      if (editable && choice.response===2) { await customize(saved); return false; }
      if (choice.response!==0 && choice.response!==1) return false;
      const update=choice.response===1;
      const action=update?'更新':'安装';
      let dir=update?saved:'';
      let pick=manual || choice.checkboxChecked || (!update && !!saved);
      for (;;) {
        if (pick) { dir=await choose(update); if (!dir) return false; }
        let result;
        try {
          result=await setup(script,dir,update?'Update':'Install',execute);
          if (!result) { pick=true; continue; }
        } catch (e) {
          const a=await dialog.showMessageBox({type:'error',title,message:action+'未完成',
            detail:e.message,buttons:['重试','重新选择安装方式','取消'],cancelId:2});
          if (a.response===1) break;
          if (a.response!==0) return false;
          pick=false;
          continue;
        }
        saved=result.dir;
        try {
          fs.mkdirSync(path.dirname(cfg),{recursive:true});
          fs.writeFileSync(cfg,JSON.stringify({dir:saved}),'utf8');
        } catch (e) {
          await dialog.showMessageBox({type:'warning',title,message:action+'已完成，但无法记住安装位置',
            detail:'下次更新时可手动选择此目录。\n'+saved+'\n\n'+e.message});
        }
        if (/其他版本|另有电台/.test(result.details)) {
          await dialog.showMessageBox({type:'warning',title,message:'请留意现有模组',detail:result.details});
        }
        if (manual) return true;
        const {response}=await dialog.showMessageBox({
          type:'info',title,message:action+'完成，以后直接启动游戏',
          detail:'用 VODKA 启动游戏，在角色手机里打开音乐应用。\n上车后可以在应用里调台，或从电台轮盘选择你的电台。\n\n播放器随游戏在后台运行。以后可从模组目录的 GDPlayer 文件夹打开 GDStudio.exe 修改名称和图标。\n\n安装位置  '+saved,
          buttons:['完成','打开音乐台和管理菜单','个性化'],defaultId:0,cancelId:0
        });
        if (response===2) await customize(saved);
        return response===1;
      }
    }
  }
  async function remove() {
    if (!saved) return;
    const a=await dialog.showMessageBox({type:'question',title,
      message:'卸载 GDStudio 并还原备份？',detail:'请先退出游戏和 VODKA。\n'+saved,
      buttons:['取消','卸载并退出'],cancelId:0,defaultId:0});
    if (a.response!==1) return;
    try {
      if (!await setup(script,saved,'Uninstall',execute)) throw Error('找不到原来的安装目录。');
      fs.rmSync(cfg,{force:true});
      app.quit();
    } catch (e) { dialog.showErrorBox('卸载未完成',e.message); }
  }
  return {install,remove,root:()=>saved};
}
module.exports={installer,parseResult};
