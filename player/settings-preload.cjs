'use strict';
const {contextBridge, ipcRenderer} = require('electron');
const call = (op, data) => ipcRenderer.invoke('gd-studio:settings',op,data).then(reply=>{
  if (reply.error) throw Error(reply.error);
  return reply.value;
});
contextBridge.exposeInMainWorld('studio', {
  load:()=>call('load'),
  pick:kind=>call('pick',kind),
  save:values=>call('save',values),
  cancel:()=>call('cancel')
});
