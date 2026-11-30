// The only door between the UI and the computer: named calls into the main process, and the events it sends back.
const { contextBridge, ipcRenderer, webUtils } = require("electron");

const CALLS = new Set([
  "app:init", "app:open-path", "ws:choose", "ws:create", "ws:open", "ws:forget", "pieces:list", "piece:get", "piece:create",
  "piece:addFiles", "piece:read", "piece:brief", "org:update", "search", "files:pick", "files:open", "files:reveal",
  "files:openAny", "files:import", "find:scan", "kit:check", "kit:brands", "kit:packages", "kit:build", "kit:boards",
  "kit:sample", "board:build", "board:load", "board:save", "claude:status", "claude:send", "claude:stop", "claude:running", "claude:handoff",
  "clipboard:write", "settings:set", "open:external",
]);
const EVENTS = new Set(["ws:changed", "task", "claude", "menu", "toast", "focus", "open-path"]);

contextBridge.exposeInMainWorld("studio", {
  call: async (channel, ...args) => {
    if (!CALLS.has(channel)) throw new Error("unknown call " + channel);
    try { return await ipcRenderer.invoke(channel, ...args); }
    catch (e) { throw new Error(String(e && e.message || e).replace(/^Error invoking remote method '[^']+': (Error: )?/, "")); }
  },
  on: (channel, fn) => {
    if (!EVENTS.has(channel)) return () => {};
    const h = (_e, data) => fn(data);
    ipcRenderer.on(channel, h);
    return () => ipcRenderer.removeListener(channel, h);
  },
  pathForFile: file => webUtils.getPathForFile(file),
});
