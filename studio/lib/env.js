// Finding the tools Prism needs on this computer: bash (run.sh), node and python3 (the kit), pandoc, and the claude CLI.
// A Mac app opened from the Finder gets a bare PATH (/usr/bin:/bin...), so Homebrew, nvm and ~/.local/bin are missing;
// the login shell's PATH is read once and merged in. On Windows, Git Bash is used for run.sh, never the WSL launcher in System32.
const { execFileSync, execFile } = require("child_process");
const fs = require("fs"), path = require("path"), os = require("os");

const isWin = process.platform === "win32";
let cached = null;

function loginPath() {
  if (cached) return cached;
  const parts = (process.env.PATH || "").split(path.delimiter);
  const home = os.homedir();
  if (!isWin) {
    try {
      const sh = process.env.SHELL || (process.platform === "darwin" ? "/bin/zsh" : "/bin/bash");
      const out = execFileSync(sh, ["-ilc", 'printf "__PATH__%s__PATH__" "$PATH"'], { timeout: 4000, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] });
      const m = /__PATH__(.*?)__PATH__/.exec(out);
      if (m) parts.unshift(...m[1].split(":"));
    } catch { /* no login shell: keep what we have */ }
    parts.push("/opt/homebrew/bin", "/usr/local/bin", path.join(home, ".local/bin"), path.join(home, ".claude/local"), path.join(home, ".npm-global/bin"), "/usr/bin", "/bin");
  } else {
    const pf = process.env.ProgramFiles || "C:\\Program Files", local = process.env.LOCALAPPDATA || path.join(home, "AppData", "Local");
    parts.push(path.join(pf, "Git", "bin"), path.join(pf, "Git", "usr", "bin"), path.join(local, "Programs", "Git", "bin"),
      path.join(process.env.APPDATA || path.join(home, "AppData", "Roaming"), "npm"), path.join(home, ".local", "bin"), path.join(pf, "nodejs"));
  }
  cached = [...new Set(parts.filter(Boolean))].join(path.delimiter);
  return cached;
}

function env(extra = {}) {
  const e = { ...process.env, PATH: loginPath(), ...extra };
  delete e.ELECTRON_RUN_AS_NODE;
  return e;
}

// The first executable called `name` on the merged PATH, or the override when it exists.
function which(name, override) {
  if (override) return fs.existsSync(override) ? override : null;
  const exts = isWin ? [".exe", ".cmd", ".bat", ""] : [""];
  for (const dir of loginPath().split(path.delimiter)) {
    for (const ext of exts) {
      const p = path.join(dir, name + ext);
      if (isWin && name === "bash" && /\\(System32|WindowsApps)\\/i.test(p)) continue;
      if (isWin && /\\WindowsApps\\/i.test(p) && /python/i.test(name)) continue; // the Microsoft Store stub, not Python
      try { if (fs.statSync(p).isFile()) return p; } catch { /* next */ }
    }
  }
  return null;
}

function version(bin, args = ["--version"]) {
  return new Promise(resolve => {
    if (!bin) return resolve(null);
    const opts = { env: env(), timeout: 8000, windowsHide: true, shell: isWin && /\.(cmd|bat)$/i.test(bin) };
    execFile(opts.shell ? `"${bin}"` : bin, args, opts, (err, out, errOut) => {
      if (err && !out) return resolve(null);
      resolve(String(out || errOut).trim().split(/\r?\n/)[0].slice(0, 120));
    });
  });
}

// Every tool the kit and Studio use, with where it was found and its version, for the Setup check.
async function check(settings = {}) {
  const tools = [
    { id: "bash", label: "Bash", why: "Runs the Prism kit (run.sh)", bin: which("bash", settings.bashPath), help: isWin ? "Install Git for Windows (it includes Git Bash)." : "" },
    { id: "node", label: "Node.js 20+", why: "Builds every output", bin: which("node"), help: "Install Node.js 20 or newer from nodejs.org." },
    { id: "python3", label: "Python 3.10+", why: "Checks, previews and verification", bin: which(isWin ? "python" : "python3") || which("python3"), help: "Install Python 3 from python.org." },
    { id: "pandoc", label: "pandoc", why: "Sheets, brochures and cards (the kit installs it if missing)", bin: which("pandoc"), help: "Optional: the kit installs a copy the first time a sheet is built.", optional: true },
    { id: "claude", label: "Claude Code", why: "Drafting, proofing and revising with Claude", bin: which("claude", settings.claudePath), help: "Install Claude Code and sign in, or use the Cowork handoff.", optional: true },
  ];
  await Promise.all(tools.map(async t => { t.version = await version(t.bin); t.ok = !!t.bin; }));
  return tools.map(({ id, label, why, bin, version: v, ok, help, optional }) => ({ id, label, why, path: bin, version: v, ok, help, optional: !!optional }));
}

// Paths handed to Git Bash read best with forward slashes.
const toBash = p => (isWin ? String(p).replace(/\\/g, "/") : p);

module.exports = { isWin, loginPath, env, which, version, check, toBash, _reset: () => { cached = null; } };
