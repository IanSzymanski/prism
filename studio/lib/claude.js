// Claude for a piece: Claude Code on this computer when it is installed and signed in, run in the workspace with the
// Prism plugin Studio ships, one conversation per piece (resumed by its session id), its stream shown in the chat panel.
// Without Claude Code, the same message is copied for a Cowork task pointed at the workspace folder.
const { spawn } = require("child_process");
const fs = require("fs"), path = require("path"), crypto = require("crypto");
const E = require("./env");

// Told to Claude on every turn. Kept free of quotes, ampersands, pipes, angle brackets, carets, percent signs and line
// breaks, so it passes through a Windows .cmd shim unchanged.
const STUDIO_CONTEXT = [
  "You are running inside Prism Studio, a desktop app on the person's computer, with the Prism plugin.",
  "The current folder is their Prism workspace: each piece is a folder in it, and Studio shows its words, files, boards and outputs as they change on disk.",
  "The person reads your replies in Studio's chat panel and answers there. The question tool is not available: ask questions in plain text as short numbered options, one round at a time.",
  "Write for a designer, in plain words: say what changed in the piece (the headline, a paragraph, the sheet, the deck), never file names, paths, Markdown, boards, the kit or commands, unless the person asks for them.",
  "Keep replies short. When asked to shorten something, make it clearly shorter and say by how much.",
  "When you change words that were already approved, end by saying the new version is waiting for approval in Studio (the Approve button on the Words tab), not that the person should say done.",
  "Design mode: Studio opens design-mode boards itself. When a piece's format files are ready, build every board from the piece folder with the kit's wire command (run.sh wire formats/NAME.md --out wire for each format), then say design mode is ready in Studio and that done builds the files.",
  "Publish a Claude Design canvas only when the person asks for Claude Design by name; record its link with the kit's state canvas command so Studio can open it.",
  "When Studio sends a design-mode report (lines starting MOVED, REMOVED, REORDER, EDITED, LINK, ADDED or NOT CARRIED), the moves and removals are already applied to the format file and vetted; apply the rest as the prism-produce skill's design session says, then rebuild the boards.",
].join(" ");

const sessionFile = dir => path.join(dir, ".prism", "studio-claude.json");
const chatFile = dir => path.join(dir, ".prism", "studio-chat.jsonl");

function readSession(dir) { try { return JSON.parse(fs.readFileSync(sessionFile(dir), "utf8")); } catch { return null; } }
function writeSession(dir, s) { fs.mkdirSync(path.dirname(sessionFile(dir)), { recursive: true }); fs.writeFileSync(sessionFile(dir), JSON.stringify(s, null, 1) + "\n"); }
function appendChat(dir, entry) {
  fs.mkdirSync(path.dirname(chatFile(dir)), { recursive: true });
  fs.appendFileSync(chatFile(dir), JSON.stringify({ at: new Date().toISOString(), ...entry }) + "\n");
}

async function detect(settings = {}) {
  const bin = E.which("claude", settings.claudePath);
  return { available: !!bin, path: bin, version: bin ? await E.version(bin) : null };
}

// A one-line description of a tool call for the activity list.
function describeTool(name, input = {}, cwd) {
  const rel = p => (p && cwd ? path.relative(cwd, p) || p : p);
  switch (name) {
    case "Bash": return { label: "Ran", detail: String(input.command || "").replace(/\s+/g, " ").slice(0, 160) };
    case "Write": return { label: "Wrote", detail: rel(input.file_path) };
    case "Edit": case "MultiEdit": return { label: "Edited", detail: rel(input.file_path) };
    case "Read": return { label: "Read", detail: rel(input.file_path) };
    case "Skill": return { label: "Skill", detail: input.skill || input.command || "" };
    case "Task": case "Agent": return { label: "Agent", detail: input.description || input.subagent_type || "" };
    case "Glob": case "Grep": return { label: name === "Glob" ? "Looked for" : "Searched", detail: input.pattern || "" };
    default: return { label: name, detail: "" };
  }
}

// stream-json lines from `claude -p --output-format stream-json --verbose` as the events Studio shows.
function mapEvent(msg, cwd) {
  const out = [];
  if (!msg || typeof msg !== "object") return out;
  if (msg.type === "system" && msg.subtype === "init") out.push({ kind: "init", sessionId: msg.session_id, model: msg.model });
  else if (msg.type === "assistant" && msg.message && Array.isArray(msg.message.content)) {
    if (msg.parent_tool_use_id) return out; // a subagent's own turns: its tool call already shows as one line
    for (const c of msg.message.content) {
      if (c.type === "text" && c.text && c.text.trim()) out.push({ kind: "text", text: c.text });
      else if (c.type === "tool_use") out.push({ kind: "tool", id: c.id, name: c.name, ...describeTool(c.name, c.input, cwd) });
    }
  } else if (msg.type === "user" && msg.message && Array.isArray(msg.message.content)) {
    for (const c of msg.message.content) if (c.type === "tool_result" && c.is_error) out.push({ kind: "tool_error", id: c.tool_use_id, text: String(typeof c.content === "string" ? c.content : JSON.stringify(c.content)).slice(0, 300) });
  } else if (msg.type === "result") {
    out.push({ kind: "done", ok: !msg.is_error, text: msg.is_error ? String(msg.result || msg.subtype || "Claude stopped with an error") : null, sessionId: msg.session_id, cost: msg.total_cost_usd, ms: msg.duration_ms });
  }
  return out;
}

function quoteForCmd(a) { return /^[\w@%+=:,./\\-]+$/.test(a) ? a : `"${String(a).replace(/"/g, '\\"')}"`; }

class Claude {
  constructor({ settings = {}, pluginDir } = {}) {
    this.settings = settings;
    this.pluginDir = pluginDir;
    this.running = new Map();
  }
  args(sessionArgs) {
    const s = this.settings;
    const a = ["-p", "--output-format", "stream-json", "--verbose", "--permission-mode", s.permissionMode || "acceptEdits", "--disallowedTools", "AskUserQuestion", "--append-system-prompt", STUDIO_CONTEXT, ...sessionArgs];
    if (s.allowCommands !== false) a.push("--allowedTools", "Bash,Read,Write,Edit,Glob,Grep,Skill,Task,Agent,TodoWrite");
    if (s.useBundledPlugin !== false && this.pluginDir) a.push("--plugin-dir", this.pluginDir);
    if (s.model) a.push("--model", s.model);
    return a;
  }
  isRunning(key) { return this.running.has(key); }
  stop(key) { const c = this.running.get(key); if (c) { c.kill(); this.running.delete(key); return true; } return false; }

  // One turn: the message goes in on stdin (never through a shell), the stream comes back as events.
  send({ ws, dir, text, onEvent = () => {} }) {
    const bin = E.which("claude", this.settings.claudePath);
    if (!bin) throw new Error("Claude Code isn't installed on this computer. Use Copy for Cowork instead.");
    const key = dir || ws;
    if (this.running.has(key)) throw new Error("Claude is still working on this piece.");
    const prev = readSession(key);
    const sessionId = prev && prev.sessionId ? prev.sessionId : crypto.randomUUID();
    const sessionArgs = prev && prev.sessionId && prev.started ? ["--resume", sessionId] : ["--session-id", sessionId];
    const args = this.args(sessionArgs);
    const shell = E.isWin && /\.(cmd|bat)$/i.test(bin);
    const child = spawn(shell ? `"${bin}"` : bin, shell ? args.map(quoteForCmd) : args, { cwd: ws, env: E.env(), windowsHide: true, shell });
    this.running.set(key, child);
    appendChat(key, { role: "user", text });
    writeSession(key, { sessionId, started: true, updated: new Date().toISOString() });
    let sawDone = false;
    const emit = ev => {
      if (ev.kind === "done") sawDone = true;
      if (ev.kind === "text") appendChat(key, { role: "assistant", text: ev.text });
      else if (ev.kind === "tool") appendChat(key, { role: "activity", label: ev.label, detail: ev.detail });
      else if (ev.kind === "done") appendChat(key, { role: "done", ok: ev.ok, text: ev.text, cost: ev.cost });
      onEvent(ev);
    };
    let buf = "", errText = "";
    child.stdout.on("data", chunk => {
      const lines = (buf + chunk.toString("utf8")).split("\n");
      buf = lines.pop();
      for (const line of lines) { if (!line.trim()) continue; let m; try { m = JSON.parse(line); } catch { continue; } mapEvent(m, ws).forEach(emit); }
    });
    child.stderr.on("data", chunk => { errText = (errText + chunk.toString("utf8")).slice(-4000); });
    let finished = false;
    const finish = (ok, text) => { if (finished) return; finished = true; this.running.delete(key); if (!ok) emit({ kind: "done", ok: false, text }); onEvent({ kind: "closed" }); };
    child.on("error", e => finish(false, "Claude Code couldn't start: " + e.message));
    child.on("close", code => {
      if (buf.trim()) { try { mapEvent(JSON.parse(buf), ws).forEach(emit); } catch { /* partial line */ } }
      if (code !== 0 && !sawDone) finish(false, errText.trim().split("\n").slice(-6).join("\n") || `Claude Code stopped (exit ${code}).`);
      else finish(true);
    });
    child.stdin.end(text);
    return { sessionId };
  }
}

// The message for a Cowork task, when Claude Code isn't here: the same words, with where the piece is.
function handoff(ws, slug, text) {
  return [`Use Prism in my workspace folder (${ws})${slug ? `, on the piece in ${slug}/` : ""}.`, text].join("\n\n");
}

module.exports = { Claude, detect, mapEvent, describeTool, handoff, STUDIO_CONTEXT, readSession, chatFile };
