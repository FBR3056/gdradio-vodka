'use strict';
const {test} = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const {installer} = require('../player/install.cjs');

const target='D:\\游戏目录\\VODKA\\mods';
const choices=['首次安装','更新已有版本','取消'];
function fixture(t,responses,errors=[]) {
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'gdradio-install-'));
  t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
  const root=process.env.SystemRoot;
  if (!root) {
    process.env.SystemRoot='C:\\Windows';
    t.after(()=>{delete process.env.SystemRoot;});
  }
  const dialogs=[], calls=[], opens=[];
  const app={getPath:()=>dir,quit(){ this.exited=true; }};
  const dialog={
    async showMessageBox(box) {
      dialogs.push(box);
      assert.ok(responses.length,'Unexpected dialog '+box.message);
      const action=responses.shift();
      return typeof action==='number'?{response:action}:action;
    },
    async showOpenDialog(options) {
      opens.push(options);
      return {filePaths:responses.shift()};
    }
  };
  async function execute(file,args,options) {
    calls.push({file,args,options});
    if (errors.length) throw errors.shift();
    return {stdout:'GDROOT='+Buffer.from(target).toString('base64')+'\r\n'};
  }
  function savedPath() {
    const modDir=path.join(dir,'mods');
    const manifest=path.join(modDir,'.GDRadio-backup-v1','install.json');
    fs.mkdirSync(path.dirname(manifest),{recursive:true});
    fs.writeFileSync(manifest,'{}');
    fs.writeFileSync(path.join(dir,'vodka.json'),JSON.stringify({dir:modDir}));
    return modDir;
  }
  const edits=[];
  return {app,dir,savedPath,dialogs,calls,opens,edits,
    launch:()=>installer({app,dialog,customize:async root=>edits.push(root)},execute)};
}

test('first setup prompts once, requests Install and stops on 完成',async t=>{
  const f=fixture(t,[0,0]);
  const setup=f.launch();
  assert.equal(await setup.install(),false);
  assert.deepEqual(f.dialogs[0].buttons,choices);
  assert.equal(f.dialogs[0].defaultId,0);
  assert.match(f.dialogs[0].detail,/2\.0/);
  assert.match(f.dialogs[1].message,/安装完成/);
  assert.equal(f.calls.length,1);
  assert.deepEqual(f.calls[0].args.slice(-3),['-Ensure','-Mode','Install']);
  assert.equal(setup.root(),target);
  assert.equal(JSON.parse(fs.readFileSync(path.join(f.dir,'vodka.json'))).dir,target);
});

test('saved installation still prompts and cancel never runs PowerShell',async t=>{
  const f=fixture(t,[2]);
  const saved=f.savedPath();
  const setup=f.launch();
  assert.equal(await setup.install(),false);
  assert.deepEqual(f.dialogs[0].buttons,choices);
  assert.equal(f.dialogs[0].defaultId,1);
  assert.ok(f.dialogs[0].detail.includes(saved));
  assert.equal(f.calls.length,0);
  assert.equal(setup.root(),saved);
});

test('update reuses the recorded directory and can open management',async t=>{
  const f=fixture(t,[1,1,1]);
  const saved=f.savedPath();
  const setup=f.launch();
  assert.equal(await setup.install(),true);
  assert.deepEqual(f.calls[0].args.slice(-5),['-Ensure','-ModsPath',saved,'-Mode','Update']);
  assert.match(f.dialogs[1].message,/更新完成/);
  await setup.remove();
  assert.deepEqual(f.calls[1].args.slice(-4),['-Ensure','-ModsPath',target,'-Uninstall']);
  assert.equal(f.app.exited,true);
});

test('a moved install can be located manually without installing over a different copy',async t=>{
  const f=fixture(t,[{response:1,checkboxChecked:true},[target],0]);
  f.savedPath();
  assert.equal(await f.launch().install(),false);
  assert.equal(f.opens.length,1);
  assert.deepEqual(f.calls[0].args.slice(-4),['-ModsPath',target,'-Mode','Update']);
});

test('ambiguous detection opens a picker and never silently switches update to install',async t=>{
  const f=fixture(t,[1,[target],2],[{code:2},{code:1,stdout:'请先卸载旧版'}]);
  assert.equal(await f.launch().install(),false);
  assert.equal(f.calls.length,2);
  assert.deepEqual(f.calls[0].args.slice(-3),['-Ensure','-Mode','Update']);
  assert.deepEqual(f.calls[1].args.slice(-4),['-ModsPath',target,'-Mode','Update']);
  assert.equal(f.dialogs[1].detail,'请先卸载旧版');
  assert.equal(fs.existsSync(path.join(f.dir,'vodka.json')),false);
});

test('choosing the wrong mode can be corrected without restarting the installer',async t=>{
  const f=fixture(t,[0,1,1,0],[{code:1,stdout:'请选择更新已有版本'}]);
  assert.equal(await f.launch().install(),false);
  assert.equal(f.calls.length,2);
  assert.equal(f.calls[0].args.at(-1),'Install');
  assert.deepEqual(f.dialogs[2].buttons,choices);
  assert.equal(f.calls[1].args.at(-1),'Update');
});

test('first install with a saved copy asks for a separate destination and respects cancellation',async t=>{
  const f=fixture(t,[0,[]]);
  f.savedPath();
  assert.equal(await f.launch().install(),false);
  assert.equal(f.opens.length,1);
  assert.equal(f.calls.length,0);
});

test('personalization is accessible on first install and later without a repair',async t=>{
  const f=fixture(t,[0,2,2]);
  assert.equal(await f.launch().install(),false);
  assert.deepEqual(f.edits,[target]);
  const installed=f.savedPath();
  fs.mkdirSync(path.join(installed,'GDPlayer'));
  fs.writeFileSync(path.join(installed,'GDPlayer','GDStudio.exe'),'fixture');
  assert.equal(await f.launch().install(),false);
  assert.deepEqual(f.dialogs.at(-1).buttons,['首次安装','更新已有版本','个性化','取消']);
  assert.equal(f.calls.length,1);
  assert.deepEqual(f.edits,[target,installed]);
});
