'use strict';
// Safe bridge for the approval card window. It can only read its one request and answer Approve, Deny or Always allow.

const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('rookApproval', {
  get: () => ipcRenderer.invoke('rookApproval:get'),
  answer: (answer) => ipcRenderer.send('rookApproval:answer', answer === true ? true : answer === 'always' ? 'always' : false),
});
