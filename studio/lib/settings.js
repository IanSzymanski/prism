// Studio's own settings, kept in the app's user-data folder (never in a workspace): the open workspace, recent ones,
// tool paths and how Claude runs.
const fs = require("fs"), path = require("path");

const DEFAULTS = {
  workspace: null,
  name: "",
  recent: [],
  claudePath: "",
  bashPath: "",
  pluginDir: "",
  useBundledPlugin: true,
  permissionMode: "acceptEdits",
  allowCommands: true,
  model: "",
  view: "grid",
  theme: "system",
  technical: false,
};

class Settings {
  constructor(dir) {
    this.file = path.join(dir, "settings.json");
    try { this.data = { ...DEFAULTS, ...JSON.parse(fs.readFileSync(this.file, "utf8")) }; } catch { this.data = { ...DEFAULTS }; }
  }
  get() { return { ...this.data }; }
  set(patch) {
    for (const [k, v] of Object.entries(patch || {})) if (k in DEFAULTS) this.data[k] = v;
    this.save();
    return this.get();
  }
  remember(ws) {
    this.data.workspace = ws;
    this.data.recent = [ws, ...this.data.recent.filter(r => r !== ws)].slice(0, 8);
    this.save();
  }
  forget(ws) {
    this.data.recent = this.data.recent.filter(r => r !== ws);
    if (this.data.workspace === ws) this.data.workspace = null;
    this.save();
  }
  save() {
    fs.mkdirSync(path.dirname(this.file), { recursive: true });
    fs.writeFileSync(this.file, JSON.stringify(this.data, null, 1) + "\n");
  }
}

module.exports = { Settings, DEFAULTS };
