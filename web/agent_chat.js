import { app } from "../../scripts/app.js";
import { api } from "../../scripts/api.js";
import { iconsReady, setButtonIcon, applyIcons } from "./agent_icons.js";
import { hookReaches, hostPurpose, wireIntoAnchor, showPythonResult } from "./agent_hook.js";
import { flowTitle, FLOW_TITLE_SEP } from "./agent_flow.js";
import { flowPurpose, isHookNode, isReviewNode, isEditNode, isExecNode, isExecSlot, execSource, onExecWire,
         execPredecessors } from "./agent_exec.js";
import { isAgentReviewer } from "./agent_review.js";
import { anyBranchRunning, groupLabel, hasPlan, hasRun, planChips, planLine, proposalGroup,
         stageLabel, stageMark, stageNote, stageTitle } from "./agent_plan.js";
import { normaliseTag, registerTagBox } from "./agent_tags.js";
import { eventInside, eventTarget } from "./agent_ui_root.js";
import { splitChoices, choicesHtml, CHOICES_CSS } from "./agent_choices.js";
import { altWordJump, fullSizeSrc, showFullSize } from "./agent_composer_keys.js";
import { ProbeLoop, openWorkflows } from "./agent_probe.js";
import { collectHistorySelection } from "./agent_history_selection.js";
import { collectViewerState } from "./agent_viewer_state.js";
import { openConversationManager, renameConversation, deleteConversations,
         searchConversations } from "./agent_conversations.js";
import { backendBase, backendReady, hostRefusal, rediscoverBackend } from "./agent_backend.js";
import { openTagManager } from "./agent_tag_manager.js";
import { searchableSelect } from "./agent_combo.js";
import { formatUsage } from "./agent_usage.js";
import { standardSize } from "./agent_canvas.js";
import { installPanelHost } from "./agent_panel_host.js";
import { GAPS, GROUP_COLOR, OUTPUTS_COLOR, OUTPUTS_TITLE, OUTPUT_CELL, blockOrigin, groupBox,
         groupNameFor, isAgentGroup, layoutBlock, outputSlot, outputsOrigin, outputsReach,
         flowArrange, boundsOf, overlaps, chainItems, chainOrigin,
         isMediaSourceShape } from "./agent_layout.js";

// agentY chat — a ComfyUI sidebar tab that talks to the agentY headless chat host
// (src/utils/agentY_server.py) over HTTP/SSE. It replaces the Chainlit
// GUI: the agent's *text* streams into this panel, while every generated image /
// video is dropped onto the ComfyUI graph as an image / video loader node
// (see onOutput → injectNode). Conversations, slash commands, and thread history
// mirror what the old Chainlit UI offered.

// The node classes the execution wire runs through; their `exec` input is taken
// out of a captured graph (see _captureCanvasGraph).

// This page's id for the host: ComfyUI's own websocket id. It names the page in the
// heartbeat, in the canvas snapshot and with every message, so a turn nobody
// streams (the turn API, Slack) can find the page that shows ITS conversation and
// edit that canvas only - never whichever tab happens to be open. The same id is
// what the extension aims `agent.load_workflow` and friends at.
function panelClientId() {
  try { return String(api.clientId || api.initialClientId || ""); } catch (_) { return ""; }
}
try { window.__agentyClientId = panelClientId; } catch (_) {}

const EXEC_CLASSES = ["AgentYHook", "AgentYReview", "AgentYLoopStart", "AgentYLoopBreak", "AgentYCondition",
                      "AgentYJoin", "AgentYEdit"];

// Where /help opens: the GitHub-rendered usage guide (images render inline).
const DOCS_URL = "https://github.com/szprivate/agentY/blob/main/docs/using-agentY.md";
// Remember which conversation was open so switching away from the sidebar tab
// and back (ComfyUI unmounts/remounts the panel) reopens it instead of a blank
// new chat.
const ACTIVE_THREAD_KEY = "agentY_active_thread";

// The ComfyUI server that serves this sidebar (NOT the agentY host, which is on
// its own port — see agent_backend.js).
// The "Start server" button hits the agentY-comfyuiConnect extension's route on
// THIS origin, because the agentY host it would launch is the one that's down.
function comfyBase() {
  return location.origin;
}

// A result that is a sound file: kind "audio", or a plain "file" with a sound's
// name (the host says "audio" only when a loader node was chosen for sound).
const AUDIO_NAME = /\.(wav|mp3|flac|ogg|oga|m4a|aac|opus|weba)$/i;
export function isAudioOutput(ev) {
  if (!ev) return false;
  if (ev.kind === "audio") return true;
  if (ev.kind && ev.kind !== "file") return false;
  return AUDIO_NAME.test(String(ev.filename || ev.name || ev.path || ""));
}

// A sound's player in the chat: play/pause, stop, a playhead to click or drag,
// and the time - the small inline player a web page has, drawn in the panel's
// own colours (the browser's own <audio controls> is a wide grey bar with a
// volume slider and a menu). The <audio> itself is inside, without controls,
// so the file is still loaded and decoded by the browser. Starting one sound
// pauses whichever other one in the panel is playing.
let _soundPlaying = null;
const SND_ICON = {
  play: '<svg viewBox="0 0 16 16" width="12" height="12" aria-hidden="true"><path d="M4 2.5v11l9-5.5z" fill="currentColor"/></svg>',
  pause: '<svg viewBox="0 0 16 16" width="12" height="12" aria-hidden="true"><path d="M3.5 2.5h3v11h-3zM9.5 2.5h3v11h-3z" fill="currentColor"/></svg>',
  stop: '<svg viewBox="0 0 16 16" width="11" height="11" aria-hidden="true"><path d="M3 3h10v10H3z" fill="currentColor"/></svg>',
};
function soundTime(t) {
  if (!isFinite(t) || t < 0) t = 0;
  const m = Math.floor(t / 60), sec = Math.floor(t % 60);
  return m + ":" + String(sec).padStart(2, "0");
}
function soundPlayer(src) {
  const audio = el("audio", { className: "ay-out-audio", src, preload: "metadata" });
  const play = el("button", { type: "button", className: "ay-snd-btn ay-snd-play", title: "Play",
                              innerHTML: SND_ICON.play });
  const stop = el("button", { type: "button", className: "ay-snd-btn ay-snd-stop", title: "Stop",
                              innerHTML: SND_ICON.stop });
  const fill = el("div", { className: "ay-snd-fill" });
  const head = el("div", { className: "ay-snd-head" });
  const bar = el("div", { className: "ay-snd-bar", tabIndex: 0, title: "Click or drag to move the playhead" },
    [el("div", { className: "ay-snd-track" }, [fill]), head]);
  bar.setAttribute("role", "slider");
  bar.setAttribute("aria-label", "Playhead");
  const time = el("span", { className: "ay-snd-time", textContent: "0:00" });
  const box = el("div", { className: "ay-snd" }, [audio, play, stop, bar, time]);

  let raf = 0;
  const draw = () => {
    const d = audio.duration, t = audio.currentTime;
    const f = isFinite(d) && d > 0 ? Math.min(1, t / d) : 0;
    fill.style.width = (f * 100) + "%";
    head.style.left = (f * 100) + "%";
    time.textContent = isFinite(d) && d > 0 ? soundTime(t) + " / " + soundTime(d) : soundTime(t);
    bar.setAttribute("aria-valuenow", String(Math.round(f * 100)));
  };
  const tick = () => { draw(); raf = audio.paused ? 0 : requestAnimationFrame(tick); };
  const shown = () => {
    const on = !audio.paused;
    play.innerHTML = on ? SND_ICON.pause : SND_ICON.play;
    play.title = on ? "Pause" : "Play";
    box.classList.toggle("playing", on);
  };
  audio.addEventListener("play", () => {
    if (_soundPlaying && _soundPlaying !== audio && !_soundPlaying.paused) _soundPlaying.pause();
    _soundPlaying = audio;
    shown();
    if (!raf) raf = requestAnimationFrame(tick);
  });
  audio.addEventListener("pause", shown);
  audio.addEventListener("ended", shown);
  for (const ev of ["loadedmetadata", "durationchange", "timeupdate", "seeked"]) audio.addEventListener(ev, draw);
  audio.addEventListener("error", () => { box.classList.add("broken"); time.textContent = "can't play"; });

  const toggle = () => {
    if (audio.paused) {
      if (_soundPlaying && _soundPlaying !== audio && !_soundPlaying.paused) _soundPlaying.pause();
      _soundPlaying = audio;
      audio.play().catch(() => {});
    } else {
      audio.pause();
    }
    shown();
  };
  play.addEventListener("click", (e) => { e.stopPropagation(); toggle(); });
  stop.addEventListener("click", (e) => {
    e.stopPropagation();
    audio.pause();
    audio.currentTime = 0;
    shown();
    draw();
  });
  const seekTo = (clientX) => {
    const r = bar.getBoundingClientRect(), d = audio.duration;
    if (!(r.width > 0) || !isFinite(d) || d <= 0) return;
    audio.currentTime = Math.max(0, Math.min(1, (clientX - r.left) / r.width)) * d;
    draw();
  };
  bar.addEventListener("pointerdown", (e) => {
    e.preventDefault();
    e.stopPropagation();
    try { bar.setPointerCapture(e.pointerId); } catch (_) { /* a synthetic event */ }
    box.classList.add("seeking");
    seekTo(e.clientX);
  });
  bar.addEventListener("pointermove", (e) => { if (box.classList.contains("seeking")) seekTo(e.clientX); });
  const release = () => box.classList.remove("seeking");
  bar.addEventListener("pointerup", release);
  bar.addEventListener("pointercancel", release);
  bar.addEventListener("keydown", (e) => {
    const d = audio.duration;
    if (!isFinite(d) || d <= 0) return;
    const step = { ArrowLeft: -1, ArrowRight: 1 }[e.key];
    if (step) { audio.currentTime = Math.max(0, Math.min(d, audio.currentTime + step * Math.max(1, d / 20))); }
    else if (e.key === "Home") audio.currentTime = 0;
    else if (e.key === " " || e.key === "Enter") toggle();
    else return;
    e.preventDefault();
    e.stopPropagation();
    draw();
  });
  return box;
}

// Highest status-line seq the panel has already shown. Persisted so a page
// reload doesn't re-dump the whole server-side ring buffer.
const STATUS_SEQ_KEY = "agentY_status_seq";
const NOTIFY_SEQ_KEY = "agentY_notify_seq";
// How long a stream we own may deliver nothing before the panel stops taking it
// as proof that a turn is still running.
//
// Not a timeout on the turn — turns legitimately take many minutes. The host
// sends a keep-alive comment every 15s for the whole of one, however quiet, so
// silence on this scale does not mean "still working": it means the stream
// stopped being one. Six keep-alive periods, so a stalled tick or a throttled
// background tab cannot trip it. Everything about the "orchestrator finished,
// panel unresponsive" failure lives in the gap this closes — the turn ends, the
// `done` does not arrive, and the reader parks forever on a connection that will
// never deliver another byte or an EOF, so the `finally` that would have freed
// the panel never runs.
const STREAM_SILENCE_MS = 90000;
// Breathing room between a node the agent drops on the canvas and its neighbours
// — used both as the gap to the block it lands beside and as the margin that
// counts as "already occupied" when looking for a free slot.
const DROP_GAP = 56;
// Assumed footprint of a node that has just been created: LiteGraph only computes
// the real size once it is drawn, and the slot has to be chosen before that.
const DROP_SIZE = [280, 140];
// How far a column of drops may grow downwards before the next one starts a new
// column beside it. A run with a dozen outputs has to stay a block sitting next
// to the workflow, not a stripe running off one edge of it.
const DROP_COL_H = 1200;

// Nodes this panel put on the canvas (generated media, written text). They are
// flagged so the NEXT drop is measured against the user's workflow rather than
// against the pile we are already building beside it — otherwise every drop
// starts further out than the last and a long run walks off the graph.
//
// The property is the real test; the title test is only for graphs saved before
// it existed, and for the span when drops were retitled "agentY · <role>". Both
// are history — nothing sets those titles now — but a graph on disk outlives the
// code that wrote it, so the test stays.
function isAgentDrop(n) {
  if (n && n.properties && n.properties.agentY_drop) return true;
  const t = String((n && n.title) || "");
  return t.startsWith("agentY · ") || t === "agentY text";
}

// Does this look like an [x, y] pair we can measure?
// It has to be asked this way round: a live node's `pos` is a Float64Array view
// (LiteGraph keeps position and size in one `Rectangle`) and its `size` is a
// Proxy over another, so `Array.isArray` is false for every node on the canvas.
// They index like arrays, which is all the placement maths ever does with them.
function isXY(v) {
  return !!v && Number.isFinite(v[0]) && Number.isFinite(v[1]);
}

// Mark a node as ours, so later placements can tell it from the user's graph.
function markAgentDrop(node) {
  try {
    node.properties = node.properties || {};
    node.properties.agentY_drop = true;
  } catch (_) {}
}
// What the machine running ComfyUI would use to start the host. Filled in by
// hostInfo() below; the defaults are only what we say before the first answer
// arrives, and on a Mac they are wrong for a moment rather than forever.
let HOST_INFO = { run_script: "run_agent.ps1", console: "PowerShell", can_autostart: true };

// Asked once and cached. The panel is a browser tab and may not be on the same
// machine as ComfyUI, so navigator.platform answers a different question than the
// one we need — which script exists over THERE.
let _hostInfoPromise = null;
function hostInfo() {
  if (!_hostInfoPromise) {
    _hostInfoPromise = fetch(comfyBase() + "/agent/host_info", { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : null))
      .then((j) => { if (j && j.ok) HOST_INFO = Object.assign({}, HOST_INFO, j); return HOST_INFO; })
      .catch(() => HOST_INFO);   // an older extension: keep the defaults
  }
  return _hostInfoPromise;
}

// Shown on the offline overlay when the agentY host isn't reachable.
//
// "Isn't running" is not the only way to be unusable, and the other way looks
// identical from here: when the host REFUSES us the health probe still answers
// (it is reachable without a token on purpose), so the panel would offer to start
// a second host — which is both the wrong fix and impossible, since the port is
// held by the host that is already running and answering.
function offlineMsg() {
  const refused = hostRefusal();
  if (refused) {
    return "**The agentY host is running, but it refused this panel.**\n\n" + refused;
  }
  const script = HOST_INFO.run_script || "run_agent.ps1";
  if (!HOST_INFO.can_autostart) {
    return "The agentY chat host isn't running. Start it to use the panel — run " +
           "`./" + script + "` in the agentY folder.";
  }
  return "The agentY chat host isn't running. Start it to use the panel — a " +
         (HOST_INFO.console || "console") + " window will open and run `" + script + "`.";
}

// The overlay's heading and its button both have to change with the message
// above, or the panel says "refused" under a title that says "offline" beside a
// button that would start a duplicate server.
function offlineTitle() {
  return hostRefusal() ? "agentY host refused this panel" : "agentY host offline";
}

// ── tiny helpers ──────────────────────────────────────────────────────────────
function el(tag, props = {}, children = []) {
  const n = document.createElement(tag);
  Object.assign(n, props);
  if (props.style) Object.assign(n.style, props.style);
  for (const c of [].concat(children)) n.append(c);
  return n;
}
function escapeHtml(s) {
  return String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
}
// One colour per agent, derived the way the memory viewer colours a session: a
// string hash onto the hue wheel, so an agent keeps its colour across turns and
// reloads with no table to maintain. The orchestrator takes the accent blue.
function agentHue(s) {
  let h = 0;
  for (const c of String(s)) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  return h % 360;
}
function agentColor(agent) {
  return !agent || agent === "orchestrator" ? "#6f97ff" : `hsl(${agentHue(agent)} 62% 62%)`;
}
// "[orchestrator] upload_image" -> { agent: "orchestrator", name: "upload_image" }.
// The host folds the agent into the name; a newer event also carries it apart.
function splitToolName(ev) {
  let agent = String(ev.agent || "").trim();
  let name = String(ev.name || "tool");
  const m = name.match(/^\[([^\]]+)\]\s*(.+)$/);
  if (m) { agent = agent || m[1]; name = m[2]; }
  return { agent, name };
}
// { agent: "vision", model: "qwen3-vl-flash" } -> "vision · qwen3-vl-flash".
function viaLabel(via) {
  const agent = String(via?.agent || "").trim();
  if (!agent) return null;
  const model = String(via.model || "").trim();
  return { agent, text: model ? `${agent} · ${model}` : agent };
}
// Minimal markdown: **bold**, `code`, newlines. Enough for the agent's messages.
// A ```choices block (agent_choices.js) becomes cards to click.
function mdToHtml(s) {
  const parts = splitChoices(s);
  if (parts.some((p) => p.choice)) {
    return parts.map((p) => (p.choice ? choicesHtml(p.choice, escapeHtml) : mdPlain(p.text))).join("");
  }
  return mdPlain(s);
}
function mdPlain(s) {
  let h = escapeHtml(s);
  h = h.replace(/`([^`]+)`/g, '<code>$1</code>');
  h = h.replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>");
  // [label](https://…) → clickable link that opens in a new tab.
  h = h.replace(/\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/g,
    '<a href="$2" target="_blank" rel="noopener" class="ay-link">$1</a>');
  h = h.replace(/\n/g, "<br>");
  return h;
}

// How long after a turn's `done` to read the canvas for its checkpoint: output
// loader nodes are still being placed when the event lands.
const CHECKPOINT_SETTLE_MS = 1500;

// A cheap fingerprint of a serialised graph: FNV-1a over its JSON, plus the
// length. `extra` is left out — it holds the viewport, which changes whenever
// anyone pans. Only ever compared with another hash made here.
function graphHash(graph) {
  let s = "";
  try {
    const { extra, ...rest } = graph || {};
    s = JSON.stringify(rest);
  } catch (_) {
    return "";
  }
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0).toString(16) + ":" + s.length;
}

// Slash commands that open one of the viewers (the same ones the Settings modal
// lists under Viewers), each through the window.agentYOpen* global its module
// sets. The first name is the one the popup offers; the rest are typed aliases.
const VIEWER_COMMANDS = [
  { names: ["history", "message_history", "log"], opener: "agentYOpenLogViewer",
    label: "message-history viewer", done: "📜 Opened the message-history log in a new tab." },
  { names: ["memory", "long_term_memory", "ltm"], opener: "agentYOpenMemoryViewer",
    label: "long-term memory viewer", done: "🧠 Opened the long-term memory viewer in a new tab." },
  { names: ["project_memory", "projectmemory"], opener: "agentYOpenProjectMemory",
    label: "project-memory editor", done: "📌 Opened the project-memory editor in a new tab." },
  { names: ["costs", "cost", "usage", "token_usage"], opener: "agentYOpenTokenUsage",
    label: "cost overview", done: "📊 Opened the cost overview." },
  { names: ["rate", "rating", "ratings"], opener: "agentYOpenRating",
    label: "rating page", done: "⭐ Opened the rating page — pick the best of each set." },
];

function viewerCommand(text) {
  const m = /^\/([a-z_ ]+?)\s*$/i.exec(String(text || "").trim());
  if (!m) return null;
  const name = m[1].toLowerCase().replace(/ /g, "_");
  return VIEWER_COMMANDS.find((v) => v.names.includes(name)) || null;
}

const SLASH_FALLBACK = [
  { name: "/help", description: "Open the agentY usage guide in a new browser tab" },
  { name: "/restart", description: "Restart the agent pipeline" },
  { name: "/stop", description: "Stop and shut down the agent" },
  { name: "/unload", description: "Unload Ollama models from VRAM" },
  { name: "/clear_vram", description: "Clear ComfyUI GPU VRAM" },
  { name: "/images", description: "List images generated in this thread" },
  { name: "/undo", description: "Undo the agent's last step in this conversation" },
  { name: "/compact", description: "Shrink this conversation's history now (old tool output trimmed, older turns summarised)" },
  { name: "/qa", description: "Show / set / clear the QA briefing outputs are checked against" },
  { name: "/history", description: "Open the message-history log viewer" },
  { name: "/memory", description: "Open the long-term memory viewer" },
  { name: "/project_memory", description: "Inspect and forget what is remembered for THIS project" },
  { name: "/costs", description: "Open the cost overview (token usage per model)" },
  { name: "/rate", description: "Open the rating page: pick the best of sibling renders" },
  { name: "/clearhistory", description: "Delete all conversation history" },
  { name: "/switch_model", description: "Switch an agent's LLM" },
  { name: "/add_workflow", description: "Add a workflow (JSON path, or 'canvas <name>' for the open graph)" },
  { name: "/resend", description: "Resend the first user message" },
  { name: "/remove_workflow", description: "Remove a workflow by name" },
];

// Model presets for the quick-switch dropdown (grouped by provider). Each entry
// is [ "<provider>,<model>", "Display name" ] — the provider,model string is
// exactly what /switch_model expects. Edit this list to add your own models.
// These mirror the host's _ANTHROPIC_MODELS / _DASHSCOPE_MODELS so the dropdown
// is still usable when the host is briefly unreachable (e.g. mid-restart) and the
// live /agentY/models list can't be fetched. Ollama models can't be known offline
// — they appear once the host answers again (see _loadModels' retry/reconnect).
const MODEL_PRESETS = {
  Anthropic: [
    ["claude,claude-haiku-4-5", "Claude Haiku 4.5"],
    ["claude,claude-sonnet-4-5", "Claude Sonnet 4.5"],
  ],
  "Alibaba (DashScope)": [
    ["dashscope,qwen3.6-flash", "Qwen3.6 Flash"],
    ["dashscope,qwen-plus", "Qwen Plus"],
    ["dashscope,qwen3.7-plus", "Qwen3.7 Plus"],
    ["dashscope,qwen-max", "Qwen Max"],
  ],
};

// Which agent(s) the model switch targets.
// Fallback scope list, used only until /agentY/switch_targets answers (or when the
// host is offline). The real list is the agent's own tier map, fetched at startup,
// so this picker and the Settings UI can never drift apart.
const MODEL_TARGETS = [
  ["all", "All tiers"],
];

// The part of `el` that is on screen: its box inside the window and inside the
// element that shows the panel (the sidebar tab, or the Image Viewer's dock panel,
// which can be shorter than the conversation and clips it).
function visibleRect(el, host, win) {
  const r = el.getBoundingClientRect();
  let left = Math.max(0, r.left), top = Math.max(0, r.top);
  let right = Math.min(win.innerWidth, r.right), bottom = Math.min(win.innerHeight, r.bottom);
  if (host && host.isConnected && host.contains(el)) {
    const a = host.getBoundingClientRect();
    left = Math.max(left, a.left); top = Math.max(top, a.top);
    right = Math.min(right, a.right); bottom = Math.min(bottom, a.bottom);
  }
  return { left, top, right: Math.max(left, right), bottom: Math.max(top, bottom) };
}

class AgentChat {
  constructor() {
    // The panel DOM (this.wrap) is built once and kept alive for the life of the
    // page. ComfyUI unmounts/remounts a sidebar tab every time you switch away and
    // back; a single persistent instance (see the singleton in registerExtension)
    // re-parents this same DOM into each fresh mount point via mount(), so an
    // in-flight turn keeps streaming into the same log instead of being orphaned
    // in a discarded instance (which is what "swallowed" messages).
    //
    // One context per conversation (_makeCtx). Several conversations can run at
    // once, so the per-turn fields below — the stream, the question it asked, the
    // reply bubble being written, the run card, the queue — and the log itself
    // belong to a conversation, not to the panel. They are reached through
    // accessors (CTX_FIELDS, installed after the class) that resolve to the
    // conversation whose event is being handled, else the one on screen. So the
    // render code reads exactly as it always did, and a conversation running
    // off-screen keeps rendering into its own log, which is swapped in when it is
    // opened again.
    this._ctxs = new Map();   // threadId -> context
    this._seenRuns = new Set();  // request ids this panel streamed or followed
    this._evCtx = null;       // set while one conversation's event is handled
    this._viewCtx = this._makeCtx(null);
    this.threadId = null;
    this.streaming = false;
    this.activeAsk = null; // request_id awaiting a reply
    this.streamThreadId = null; // conversation the in-flight stream belongs to
    this.curRequestId = null; // request_id of the in-flight turn (for Stop)
    this.abortController = null; // aborts the SSE fetch on Stop
    // A turn we know is running but are NOT streaming — adopted from /agentY/runs
    // after a reload or a conversation switch. There is no fetch behind it, so no
    // `done` event and no reader EOF will ever clear `streaming`; only a re-check
    // against the host can. Kept distinct from a stream we own for that reason.
    this._adoptedRun = false;
    // Identifies the stream that currently owns the shared streaming state, so a
    // stream that finishes after being replaced can't clear its successor's state.
    this._streamToken = 0;
    // Which reader is feeding each running turn (request_id -> reader), and when a
    // turn last ended. A second reader on the same turn replays it from its start
    // and doubles every line, so only one is ever allowed to apply a turn's events.
    this._openRuns = new Map();
    this._endedRuns = new Map();
    this._stopping = false; // set while a user-initiated stop is in progress
    this.attachments = []; // [{path,name}]
    this.commands = SLASH_FALLBACK;
    this.curAssistant = null; // DOM node currently streaming assistant text
    this.curStep = null; // {details, body}
    this._selOrder = []; // node ids in the order they were selected on the canvas
    this._consumed = {}; // nodeId -> value already sent as an input (skip re-sending unchanged)
    this.domCache = new Map(); // threadId -> {html, scroll}: live-rendered panel (thinking/step blocks) kept across conversation switches
    this._hostUp = true;
    this._lastHealth = null; // last /agentY/health body, refreshed by _hostReachable()
    this._bootId = null;     // boot_id of the host process we're talking to (restart detection)
    this._queue = []; // messages typed while a turn is running → auto-sent when it finishes
    // Set for one send when the message is already in the log: it went out
    // mid-run ("↳") and came back undelivered, so re-echoing it would double it.
    this._skipEcho = false;
    // Track the last CLI-status line shown so the on-connect / on-done buffer
    // fetch never re-renders a line already delivered live during a turn.
    this._lastStatusSeq = Number(localStorage.getItem(STATUS_SEQ_KEY) || 0) || 0;
    // Background notifications (e.g. Magnific auto-drop): highest seq already
    // handled, so the idle poll never re-drops one delivered live during a turn.
    this._lastNotifySeq = Number(localStorage.getItem(NOTIFY_SEQ_KEY) || 0) || 0;
    this._notifyTimer = null;
    this._booted = false;   // true once _bootstrap has made the first health check
    this._probing = false;  // an off-timer health probe is in flight
    this._injectStyles();
    this._build();
    installPanelHost(this);   // where the panel is shown (sidebar / viewer) and what can be dropped on it
    this._hookVisibility();
    this._bootstrap();
  }

  // ── conversations ──────────────────────────────────────────────────────────
  // A context holds one conversation's log (a live DOM element, kept while it is
  // off-screen) and everything a running turn of it writes to.
  _makeCtx(threadId) {
    const ctx = {
      threadId: threadId || null, loaded: false,
      logEl: el("div", { className: "ay-log" }),
      dockEl: el("div", { className: "ay-rundock-slot" }),
      streaming: false, activeAsk: null, streamThreadId: null, curRequestId: null,
      abortController: null, _adoptedRun: false, _streamToken: 0, _stopping: false,
      _lastStreamAt: 0, curAssistant: null, curStep: null, _thinkStep: null,
      _toolBlocks: {}, _consoleEl: null, _runEl: null, _workingEl: null, _dotsEl: null,
      _workingTimer: null, _stick: true, _freshAssistant: false, _queue: [],
      _turnGraph: null, _saidOffscreen: false, _saveTimer: null,
      _builtAt: 0,   // host time of the record this log was built from
    };
    // Does the log follow new content? Yes while the user is parked at the bottom,
    // no once they have scrolled up to read something — being yanked back down
    // every time a step line lands makes the history unreadable during a long run.
    // Read off the scroll event because an append does not move scrollTop: the flag
    // therefore still carries what the user's own last scroll said.
    // A result picture opens full size. One listener on the log, not one per
    // picture: a log rebuilt from its saved HTML (a reload, a re-opened
    // conversation, an adopted turn that finished) has no per-picture listeners,
    // and the pictures in it were dead to clicks. Shown over the panel, not in a
    // new window: see showFullSize (from the popout it opened behind the popout).
    ctx.logEl.addEventListener("click", (e) => {
      const t = eventTarget(e);
      const card = t?.closest?.(".ay-choice[data-answer]");
      if (card) { this._pickChoice(card); return; }
      const src = fullSizeSrc(t);
      if (src) showFullSize(t, src);
    });
    ctx.logEl.addEventListener("scroll", () => {
      const gap = ctx.logEl.scrollHeight - ctx.logEl.scrollTop - ctx.logEl.clientHeight;
      ctx._stick = gap < 24;
    }, { passive: true });
    // An image that decodes after it was appended changes the log's height, and a
    // scroll pinned before that lands short. `load` does not bubble, hence capture.
    ctx.logEl.addEventListener("load", () => {
      if (ctx._stick) ctx.logEl.scrollTop = ctx.logEl.scrollHeight;
    }, true);
    if (threadId) this._ctxs.set(threadId, ctx);
    return ctx;
  }

  // The conversation the code running now is about: the one whose event is being
  // handled, else the one on screen.
  _ctx() { return this._evCtx || this._viewCtx; }

  // Run fn as conversation ctx — for the parts of a stream that run after an
  // await, when the panel may be showing another conversation.
  _as(ctx, fn) {
    const prev = this._evCtx;
    this._evCtx = ctx;
    try { return fn(); } finally { this._evCtx = prev; }
  }

  // Put conversation ctx on screen: its log, its run card, its queue, and the
  // Send/Stop button for ITS turn.
  _show(ctx) {
    const prev = this._viewCtx;
    if (prev !== ctx) {
      if (prev.logEl.parentNode) prev.logEl.replaceWith(ctx.logEl);
      this.runDock.replaceChildren(ctx.dockEl);
      this._viewCtx = ctx;
      this._renderUsage();          // each conversation shows its own turn's usage
      // A log brought back keeps where its reader was; one that was following
      // new content catches up with what arrived while it was off-screen.
      if (ctx._stick) ctx.logEl.scrollTop = ctx.logEl.scrollHeight;
    }
    this._as(ctx, () => this._setBusy(ctx.streaming));
    this._refreshDock();
    this._renderQueue();
  }

  // The server named this conversation (its first message): file the context under it.
  _bindCtx(ctx, id) {
    if (!id) return;
    if (ctx.threadId !== id) {
      if (ctx.threadId && this._ctxs.get(ctx.threadId) === ctx) this._ctxs.delete(ctx.threadId);
      ctx.threadId = id;
    }
    this._ctxs.set(id, ctx);
    if (!ctx.streamThreadId) ctx.streamThreadId = id;
    if (ctx === this._viewCtx) { this._saveActive(id); this._loadThreads(); }
  }

  // Forget an idle conversation's live log, so opening it again rebuilds from the
  // host. One that is running, or on screen, keeps its log.
  _forgetCtx(id) {
    const ctx = id && this._ctxs.get(id);
    if (!ctx || ctx === this._viewCtx || ctx.streaming) return;
    this._ctxs.delete(id);
  }

  _refreshDock() {
    this.runDock.hidden = !this._viewCtx.dockEl.children.length;
  }

  // The conversations with a turn running: what the host says (which includes a
  // turn started from Slack or another browser tab) and what this panel streams.
  _runningThreads() {
    const ids = new Set(((this._lastHealth && this._lastHealth.running_threads) || []).map(String));
    for (const [id, ctx] of this._ctxs) if (ctx.streaming) ids.add(String(id));
    return ids;
  }

  // A green dot in the conversation list beside every conversation an agent is
  // working on right now.
  _refreshThreadDots() {
    if (!this.threadSel) return;
    const running = this._runningThreads();
    for (const opt of this.threadSel.options) {
      if (!opt.value) continue;
      const title = opt.dataset.title || opt.textContent.replace(/^🟢\s*/u, "");
      opt.dataset.title = title;
      const on = running.has(opt.value);
      opt.textContent = (on ? "🟢 " : "") + title;
      opt.title = on ? "An agent is working on this conversation" : "";
    }
  }

  // Attach the persistent panel DOM to the current mount point. Called on every
  // sidebar (re)mount. Re-parenting moves the live DOM (append relocates a node),
  // so a running turn's streaming text and rendered blocks survive a tab switch.
  mount(elm) {
    if (!elm) return;
    // The panel is in the viewer: a sidebar tab opened now says so (and offers it back).
    if (this._where === "viewer" && elm !== this._viewerEl) {
      this._sidebarEl = elm;
      this._showAway(elm);
      return;
    }
    if (elm !== this._viewerEl) this._sidebarEl = elm;
    this.mountEl = elm;
    elm.classList.add("ay-host");  // see .ay-host: without a real height here the bars scroll
    elm.innerHTML = "";
    elm.appendChild(this.wrap);
    this._onShown();  // the panel is back on screen: is the host still there?
    // Cheap, non-destructive refresh: repopulate the thread dropdown (in case a
    // conversation was created/deleted elsewhere) and the model list (so a vendor
    // that was down at connect — e.g. Ollama still starting — appears once it's up)
    // without touching the open log. Switching tabs away and back thus self-heals.
    if (this._hostUp) {
      this._loadThreads(); this._loadModels(); this._loadSwitchTargets();
      this._syncRunState();  // a turn may have finished (or started) while hidden
    } else this._positionOffline();  // re-parenting moves the panel; keep the overlay on it
  }

  // Load everything the panel needs. If the host isn't up yet (e.g. it was just
  // restarted), fall into the reconnect watcher so the panel self-heals instead of
  // silently showing a stale/empty list until a manual hard-reload.
  async _bootstrap() {
    if (await this._hostReachable()) { await this._afterConnect(true); }
    else this._startReconnect(true);
    this._booted = true;  // from here on, _probeNow may check on its own
  }

  // One listener for "the user is looking at this again". A backgrounded browser
  // tab has its timers throttled to roughly a tick a minute, so whatever the panel
  // shows on return can be that stale — including "ready" for a host that is long
  // gone. The sidebar's own show/hide arrives through mount() instead: ComfyUI
  // unmounts a custom sidebar tab when you switch away from it and calls render()
  // again when you come back.
  _hookVisibility() {
    if (typeof document === "undefined") return;
    document.addEventListener("visibilitychange", () => {
      if (!document.hidden) this._onShown();
    });
  }

  // The panel just became visible. Both of these are timer-driven otherwise, and
  // neither cadence is a good fit for this moment: the user is here to type, and
  // the state in front of them is whatever was true when they left.
  _onShown() {
    this._probeNow();            // don't make them wait a tick to learn the host is gone
    this._drainNotifications();  // and drop anything that finished while we weren't looking
  }

  // Check the host now instead of on the next tick. Nothing else can notice a host
  // that crashed or was stopped while the panel sat idle, and the watchers that do
  // (heartbeat at 5 s, reconnect at 2.5 s) are deliberately unhurried — it costs
  // nothing to ask once more at the one moment someone is waiting for the answer.
  async _probeNow() {
    if (!this._booted) return;                        // _bootstrap owns the first check
    if (this._probing) return;                        // a re-mount can fire this twice over
    if (this.streaming && !this._adoptedRun) return;  // a stream we own is proof of life
    this._probing = true;
    try {
      if (this._reconnectTimer) { await this._reconnectTick(); return; }  // down: back yet?
      if (await this._hostReachable()) {
        if (this._hostRestarted()) await this._afterConnect(false);
        return;
      }
      if (await this._hostReachable()) return;  // one retry: don't flap on a blip
      this._startReconnect(false);
    } finally { this._probing = false; }
  }

  async _hostReachable() {
    // Wait for port discovery before the verdict. This is the one place that
    // decides "is the host up", and on a first-ever load it would otherwise ask
    // the fallback port and answer "down" for a host that is up — which on a Mac
    // is not even a refused connection but AirPlay's 403, so the panel would
    // settle into showing a healthy agent as offline. Resolves once, then free.
    await backendReady;
    if (await this._healthAnswers()) return true;
    // Not answering where we last looked. The host may be up on a port this tab
    // has never heard of (started after the page loaded, on a new --port): ask
    // ComfyUI, and look once more only if the address actually moved.
    return (await rediscoverBackend()) && (await this._healthAnswers());
  }

  async _healthAnswers() {
    try {
      const cid = panelClientId();
      const r = await fetch(backendBase() + "/agentY/health" + (cid
        ? "?client=" + encodeURIComponent(cid) + "&thread=" + encodeURIComponent(this.threadId || "")
        : ""), { cache: "no-store" });
      if (!r.ok) return false;
      try { this._lastHealth = await r.json(); } catch (_) { this._lastHealth = null; }
      return true;
    } catch (_) { return false; }
  }

  // True when the host answering us now is a DIFFERENT process from the one we
  // were talking to before — /agentY/health carries a per-process boot_id. Without
  // this, a restart that completes between two heartbeats (a background tab
  // throttles timers to roughly one tick a minute) would pass unnoticed and the
  // panel would never say the agent is back. A pure comparison: it does not
  // consume the id, so both the heartbeat and _afterConnect can ask.
  _hostRestarted() {
    const id = this._lastHealth && this._lastHealth.boot_id;
    return !!(id && this._bootId && id !== this._bootId);
  }

  async _afterConnect(firstBoot) {
    const wasDown = this._hostUp === false;
    const restarted = this._hostRestarted();
    this._bootId = (this._lastHealth && this._lastHealth.boot_id) || this._bootId || null;
    this._setHostUp(true);
    await this._loadCommands();
    await this._loadModels();
    await this._loadSwitchTargets();
    if (firstBoot && !this.threadId) await this._restoreSession();
    else await this._loadThreads();
    // A page reload drops the SSE connection without stopping the run behind it,
    // so reconcile with the host before showing the panel as idle.
    await this._syncRunState();
    this._drainStatus(); // show any CLI notices (memory init, …) emitted before/while we connected
    this._startNotifyPoll();    // drain background auto-drops queued before we connected, and
                                // poll for more only while the host has a generation in flight
    this._startProbeLoop();     // answer what only this page can answer (a screenshot
                                // of the graph, which workflows are open in the tabs)
    this._startHeartbeat();       // notice a host that crashes or is stopped while we sit idle
    this._registerHostLocation(); // record where agentY lives so "Start server" works when it's down
    this._loadPromptLoop();       // and this conversation's prompt loop + its versions

    // Say so in the panel. Coming back from an offline overlay is obvious enough
    // visually, but a restart the panel rode out silently is not — and either way
    // the useful signal is "you can type again". Transient: never persisted into
    // the thread's saved panel HTML (see _logHtml), so restarts don't accumulate.
    if (wasDown || restarted) {
      this._sys(firstBoot ? "🟢 agentY host connected — ready."
                          : "🟢 agentY host is back — ready.", { transient: true });
    }
  }

  // ── prompt loop (✍) ─────────────────────────────────────────────────────────
  // The user's own way of refining: the agent writes a prompt into ONE node on the
  // canvas, they queue the graph in ComfyUI and look at the render, they say what to
  // change. State lives on the host, per conversation, so it survives a reload and a
  // thread switch — this is only its face.
  _setPromptLoopUI(state) {
    this._loop = state && typeof state === "object" ? state : { on: false, versions: [] };
    if (this.loopBtn) {
      this.loopBtn.classList.toggle("ay-on", !!this._loop.on);
      const target = this._loop.node_id ? ` — writing into node ${this._loop.node_id}` : "";
      this.loopBtn.title = this._loop.on
        ? `Prompt loop: ON${target}. The agent writes each prompt; you queue it. Click to stop.`
        : "Prompt loop: OFF — select your prompt node and click to start. "
          + "The agent then writes each new prompt into it and you queue the graph yourself.";
    }
    this._renderVersions();
  }

  _renderVersions() {
    const bar = this.vBarEl;
    if (!bar) return;
    const loop = this._loop || {};
    const versions = Array.isArray(loop.versions) ? loop.versions : [];
    bar.innerHTML = "";
    // Off, or on with nothing written yet: no strip. An empty strip would be a row
    // of furniture explaining that nothing has happened.
    if (!loop.on || !versions.length) {
      bar.style.display = "none";
      return;
    }
    bar.style.display = "flex";
    bar.append(el("span", { className: "ay-vlabel", textContent: "prompt" }));
    // The ACTIVE version is the one on the canvas: the newest, or the one picked
    // here. Picking never adds a version — only the agent's prompts are versions.
    const active = Number(loop.active) || (versions[versions.length - 1] || {}).v;
    versions.forEach((entry) => {
      const now = entry.v === active;
      const chip = el("button", {
        className: "ay-vchip" + (now ? " ay-vnow" : "") + (entry.rendered ? "" : " ay-vdry"),
        textContent: "v" + entry.v,
        title: (entry.text || "")
          + (entry.rendered ? "\n\n(rendered)" : "\n\n(no render yet)")
          + (now ? "\n\nActive — this is the prompt on the canvas."
                 : "\n\nClick to make this the active prompt and put it back on the canvas."),
      });
      chip.addEventListener("click", () => this._restoreVersion(entry.v));
      bar.append(chip);
    });
    if (bar.lastChild) bar.scrollLeft = bar.scrollWidth;
  }

  async _loadPromptLoop() {
    if (!this.threadId) { this._setPromptLoopUI({ on: false, versions: [] }); return; }
    try {
      const r = await fetch(backendBase() + "/agentY/prompt_loop?thread_id="
                            + encodeURIComponent(this.threadId), { cache: "no-store" });
      const j = await r.json();
      if (j && j.ok) this._setPromptLoopUI(j);
    } catch (_) { /* host down — leave the button as it is */ }
  }

  async _togglePromptLoop() {
    // Starting with a node selected points the loop at it, which is the whole
    // gesture: click the prompt node, click ✍, ask for a prompt. With nothing
    // selected the agent resolves the node on its first write (and asks when the
    // graph has several text nodes).
    if (this._loopSwitching) return;     // one switch at a time: answers could cross
    const on = !(this._loop && this._loop.on);
    // In an empty conversation there is no thread yet (the first message makes
    // one). Switching the loop on is reason enough: the host makes the thread and
    // answers with its id, and the conversation starts from here.
    if (!this.threadId && !on) return;
    const node_id = on ? String((this._selOrder || [])[0] || "") : "";
    // Show the switch at once, like the auto-graph toggle; the host's answer
    // confirms it (or puts it back). Waiting for the round trip made any delay on
    // the way — a busy host, a browser short of connections to it — look like a
    // button that did nothing.
    const before = this._loop;
    this._setPromptLoopUI(Object.assign({}, before || { versions: [] }, { on }));
    this._loopSwitching = true;
    const t0 = performance.now();
    try {
      const r = await fetch(backendBase() + "/agentY/prompt_loop", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ thread_id: this.threadId || "", on, node_id }),
      });
      const j = await r.json();
      const took = performance.now() - t0;
      if (took > 1000) {
        // Evidence for the next "the toggle is slow": the host logs when the
        // request ARRIVED (.logs/turn_trace.log, HTTP lines); this is when it left.
        console.warn(`[agentY] prompt loop switch took ${Math.round(took)} ms `
                     + `(sent ${new Date(Date.now() - took).toLocaleTimeString()})`);
      }
      if (!j || !j.ok) throw new Error((j && j.error) || "could not switch the prompt loop");
      if (!this.threadId && j.thread_id) this._bindCtx(this._ctx(), j.thread_id);
      this._setPromptLoopUI(j);
      this._sys(on
        ? "✍ Prompt loop ON" + (node_id ? ` — prompts go into node ${node_id}.` : ".")
          + " Ask for a prompt; it lands on the canvas and is queued."
          + (node_id ? "" : " Select your prompt node, or say which node it is.")
        : "✍ Prompt loop off. The versions are kept — switch it back on to carry on.");
    } catch (e) {
      this._setPromptLoopUI(before);
      this._sys("❌ " + e);
    } finally {
      this._loopSwitching = false;
    }
  }

  // The agent just put a prompt version on the canvas — a new one, or an earlier
  // one made active again. Mirror it locally so the strip moves with the turn
  // instead of after it; the host is still the record, and the next load
  // reconciles (a version this missed appears then).
  //
  // ev.queue: press ComfyUI's Queue now. The widget write was pushed on the bus
  // just before this op and events are handled in order, so the text is already
  // in the node. This page holds the graph, so it is the one that can queue it.
  _notePromptVersion(ev) {
    const loop = this._loop || { on: true, versions: [] };
    loop.on = true;
    if (ev.node_id) loop.node_id = String(ev.node_id);
    if (ev.input) loop.input = String(ev.input);
    loop.versions = Array.isArray(loop.versions) ? loop.versions : [];
    if (!loop.versions.some((e) => e.v === ev.v)) {
      loop.versions.push({ v: ev.v, text: String(ev.text || ""), rendered: false });
    }
    loop.active = ev.v;
    this._setPromptLoopUI(loop);
    if (ev.queue) this._queuePromptVersion(ev.v);
  }

  // app.queuePrompt does not hand back the job id, and api.queuePrompt (which
  // it calls) does — so listen in on that one call. The id is what lets the
  // finish event below be THIS job's, not some other run in the queue.
  async _queuePromptVersion(v) {
    const orig = api.queuePrompt;
    let promptId = "";
    api.queuePrompt = async function (...args) {
      const res = await orig.apply(this, args);
      if (res && res.prompt_id) promptId = String(res.prompt_id);
      return res;
    };
    try {
      await app.queuePrompt(0, 1);
      this._sys(`✍ v${v} queued.`);
    } catch (e) {
      this._sys(`❌ v${v} is on the canvas but could not be queued: ${e}`);
      return;
    } finally {
      api.queuePrompt = orig;
    }
    if (promptId) this._awaitPromptRender(v, promptId, this.threadId);
  }

  // The panel queued the run, so agentY never sees it finish; tell it, so it
  // pairs the render with v and runs the canvas's QA node on it right away.
  // The answer comes back HERE — the host's status bus only reaches the panel
  // during a turn.
  _awaitPromptRender(v, promptId, threadId) {
    const done = async (ev) => {
      if (String(ev?.detail?.prompt_id || "") !== promptId) return;
      for (const name of ["execution_success", "execution_error", "execution_interrupted"]) {
        api.removeEventListener(name, done);
      }
      if (ev.type !== "execution_success" || !threadId) return;
      try {
        const r = await fetch(backendBase() + "/agentY/prompt_loop", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ thread_id: threadId, rendered: v, prompt_id: promptId,
                                 canvas_hooks: this._collectCanvasHooks() }),
        });
        const j = await r.json();
        if (!j || !j.ok || threadId !== this.threadId) return;
        this._setPromptLoopUI(j);
        if (!j.judge) return;
        // Judging is a turn of its own, so the QA agent's work shows up like
        // any other agent's, and a FAIL goes straight to the orchestrator. Wait
        // for a running turn to finish first (_maybeDispatchQueued picks it up).
        this._pendingJudge = { v, threadId };
        this._maybeDispatchQueued();
      } catch (_) {
        // The next turn pairs and judges it instead.
      }
    };
    for (const name of ["execution_success", "execution_error", "execution_interrupted"]) {
      api.addEventListener(name, done);
    }
  }

  // A turn nobody typed: v's render landed. The host judges it against the
  // canvas's QA node (a [qa] card), ends there on a pass, and on a FAIL with
  // retries left has the orchestrator write the next version — which queues,
  // lands, and comes back here.
  async _judgeRender(v) {
    this._sys(`🔍 v${v} rendered — QA is judging it.`);
    let openTabs = [];
    try { openTabs = openWorkflows(); } catch (_) {}
    await this._stream({
      thread_id: this.threadId,
      message: "",
      loop_render: { v },
      canvas_hooks: this._collectCanvasHooks(),
      canvas_selection: this._collectCanvasSelection(),
      history_selection: this._historySelection(),
      viewer_state: this._viewerState(),
      canvas_prompt: await this._captureCanvasGraph(),
      open_workflows: openTabs,
    });
  }

  // Clicking a version writes it to the canvas HERE, from the host's answer —
  // not through the canvas-patch bus the agent's own edits travel on. That bus is
  // drained only while a turn is streaming, so a patch pushed by a button sat in
  // it until the next message and then landed in the middle of that turn: the
  // click looked like it had done nothing, and the canvas changed minutes later.
  // This page is holding app.graph and is the one that asked, so it does the write.
  async _restoreVersion(v) {
    if (!this.threadId) return;
    try {
      const r = await fetch(backendBase() + "/agentY/prompt_loop", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ thread_id: this.threadId, restore: v }),
      });
      const j = await r.json();
      if (!j || !j.ok) throw new Error((j && j.error) || "could not restore that version");
      this._setPromptLoopUI(j);
      const w = j.write;
      if (w && w.node_id) {
        // _applyCanvasPatch says what it did in the log, which is the feedback.
        this._applyCanvasPatch({ node_id: w.node_id, params: { [w.input]: w.text } });
        this._sys(`✍ v${w.v} is active — back on the canvas.`);
      }
    } catch (e) {
      this._sys("❌ " + e);
    }
  }

  // Tell the ComfyUI extension (same origin) where the agentY host lives, using
  // the running host's own project_root. The browser is the one component that
  // can reach BOTH the host and ComfyUI, so this is the reliable way to
  // keep the extension's .agenty_host.json current — no env var / manual config.
  // Best-effort: silently no-ops if the extension route isn't present yet (e.g.
  // ComfyUI needs a restart to load it).
  async _registerHostLocation() {
    try {
      const r = await fetch(backendBase() + "/agentY/health", { cache: "no-store" });
      if (!r.ok) return;
      const h = await r.json();
      if (!h || !h.project_root) return;
      // The host reports its own launcher (it knows its platform); older hosts
      // don't, and the extension then keeps whatever it already had rather than
      // being told the wrong operating system's script name.
      const body = { project_root: h.project_root };
      if (h.launcher) body.run_script = h.launcher;
      await fetch(comfyBase() + "/agent/register_host", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
    } catch (_) {}
  }

  // Poll the host until it answers again, then reload the bits that go stale on a
  // restart (commands, model list, thread list). Only runs while the host is down,
  // so there's no steady-state polling. Triggered on startup-if-down and whenever a
  // stream fetch fails with a connection error.
  // A host that crashes, or that the user stops with /stop, goes away silently:
  // nothing else polls while the panel is idle (the notification poll deliberately
  // stops when no generation is in flight), so the overlay never appeared and the
  // panel just looked frozen. This is the one poll that runs whenever we believe
  // the host is up — cheap, and it is the only thing that can notice.
  _startHeartbeat() {
    if (this._heartbeatTimer) return;
    this._heartbeatTimer = setInterval(async () => {
      if (!this._hostUp) return;
      // A stream we OWN is its own proof of life — but only while it is still
      // delivering. An adopted run is never proof: nothing is listening for its
      // end, and skipping the tick for it is what used to make that state
      // permanent — the notify poll stops itself once nothing is pending, so the
      // panel fell completely silent and sat on "a turn is still running here"
      // until the host was restarted.
      //
      // The silence clause is the same argument applied to our own stream, and
      // it is the general answer to a failure that has been fixed three times in
      // three places: whatever loses the `done` — an event that cannot be
      // encoded, a generator torn down, a connection that stalls without an EOF
      // — the panel ends up parked on a reader that will never return, believing
      // it is busy, refusing to send, with nothing running that could notice.
      // Trusting the stream unconditionally is what made every one of those
      // permanent. Now the trust expires, and _syncRunState asks the host.
      const ownStreamAlive = this.streaming && !this._adoptedRun && !this._streamGoneQuiet();
      // Asked even then: the host's list of running conversations is what keeps
      // the green dots right for turns this panel does not stream.
      const up = await this._hostReachable();
      if (up) this._refreshThreadDots();
      if (ownStreamAlive) return;
      if (up) {
        // Up — but is it the same process? A restart short enough to fall between
        // two ticks leaves us holding a stale command/model/thread list, so treat
        // a changed boot_id exactly like a reconnect.
        if (this._hostRestarted()) await this._afterConnect(false);
        // …and for a pending question, for the same reason an adopted run is
        // re-checked: nothing else is listening for the end of the turn that
        // asked it, so if its "done" went missing this tick is the only thing
        // that will ever notice the panel is answering nobody. And for a stream
        // of our own that has gone quiet, which is the case above.
        else if (this._adoptedRun || this.activeAsk || this._streamGoneQuiet()
                 || (!this.streaming && this.threadId && this._runningThreads().has(String(this.threadId)))
                 || (!this.streaming && this._shotLead())) {
          // The last clause: a turn started here by someone else — a lead woken by
          // its shots, a shot its lead sent more work — to be followed live.
          await this._syncRunState();
        }
        // While a run is on screen its plan is kept current: the record changes
        // in turns this page did not start (a branch finishing, a lead woken).
        if (this._shotLead() || hasRun(this._plan)) this._refreshShotBar();
        // A turn with no browser behind it (one asked for from Slack) cannot
        // capture the graph itself, so the host asks us to. This tick is the
        // only regular contact the panel has with it.
        if (this._lastHealth && this._lastHealth.want_canvas) await this._postCanvas();
        return;
      }
      if (await this._hostReachable()) return;      // one retry: don't flap on a blip
      this._startReconnect(false);
    }, 5000);
  }

  // Post what is on the canvas right now, with no message attached.
  //
  // Same payload a message carries, because it is the same question — "what is
  // the agent looking at?" — asked by a turn that has no browser of its own. A
  // Slack turn used to arrive with no graph at all, and every canvas tool
  // answered "no on-canvas graph is loaded this turn", which reads as the agent
  // refusing to look at a workflow that is open in front of you.
  async _postCanvas() {
    if (this._postingCanvas) return;
    this._postingCanvas = true;
    try {
      const body = {
        canvas_prompt: await this._captureCanvasGraph(),
        canvas_hooks: this._collectCanvasHooks(),
        canvas_selection: this._collectCanvasSelection(),
        history_selection: this._historySelection(),
        viewer_state: this._viewerState(),
        client: panelClientId(),
        thread_id: this.threadId || "",
      };
      await fetch(backendBase() + "/agentY/canvas", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
    } catch (_) {
      // The host asked and we could not answer. It falls back to running
      // without a canvas and saying so, which is the honest outcome.
    } finally {
      this._postingCanvas = false;
    }
  }

  _startReconnect(firstBoot) {
    if (this._reconnectTimer) return;
    // Held on the instance so an off-timer attempt (_probeNow, when the panel
    // comes back on screen) reconnects on exactly the terms the watcher would —
    // a first boot still restores the last conversation instead of just listing.
    this._reconnectFirst = !!firstBoot;
    this._setHostUp(false);
    this._reconnectTimer = setInterval(() => this._reconnectTick(), 2500);
  }

  async _reconnectTick() {
    if (!this._reconnectTimer) return;
    if (!(await this._hostReachable())) return;
    clearInterval(this._reconnectTimer);
    this._reconnectTimer = null;
    this._afterConnect(this._reconnectFirst);
  }

  // Reopen the conversation that was active last (survives the panel being
  // unmounted/remounted when the user switches sidebar tabs); fall back to a
  // fresh chat when there's nothing to restore or the thread is gone.
  async _restoreSession() {
    await this._loadThreads();
    let saved = null;
    try { saved = localStorage.getItem(ACTIVE_THREAD_KEY); } catch (_) {}
    const exists = saved && Array.from(this.threadSel.options).some((o) => o.value === saved);
    if (exists) {
      await this.openThread(saved);
      this.threadSel.value = saved;
    } else {
      this.newThread();
    }
  }

  _saveActive(id) { try { if (id) localStorage.setItem(ACTIVE_THREAD_KEY, id); } catch (_) {} }
  _clearActive() { try { localStorage.removeItem(ACTIVE_THREAD_KEY); } catch (_) {} }

  // ── styling ────────────────────────────────────────────────────────────────
  _injectStyles() {
    if (document.getElementById("agentY-chat-styles")) return;
    const css = `
    /* ComfyUI hands the sidebar tab a bare <div> with no height of its own, sitting
       in a .sidebar-content-container that is overflow-y:auto. Left alone it sizes to
       its content, so .ay-wrap's height:100% resolved to auto, the panel grew with the
       conversation (4001px inside a 779px container, measured), and the OUTER container
       did the scrolling — carrying the top and bottom bars off screen with it. Giving
       the host a real height is what makes the log the thing that scrolls. */
    .ay-host{height:100%;min-height:0;overflow:hidden;position:relative;}
    .ay-wrap{
      /* The long-term memory viewer's dark palette (scripts/memory_viewer.html). */
      --ay-bg:#15171c; --ay-surface:#1e2128; --ay-surface2:#262b34; --ay-code:#161a20;
      --ay-border:#2c313b; --ay-text:#e6e8ec; --ay-muted:#9aa0aa;
      --ay-accent:#6f97ff; --ay-accent2:#5c86f2; --ay-accent-soft:rgba(111,151,255,.13);
      --ay-ok:#7bd88f; --ay-danger:#e5736f;
      position:relative;display:flex;flex-direction:column;height:100%;
      max-height:100%;
      font-family:ui-sans-serif,system-ui,-apple-system,"Segoe UI",sans-serif;
      font-size:13.5px;line-height:1.5;color:var(--ay-text);background:var(--ay-bg);
    }
    .ay-bar{display:flex;gap:8px;align-items:center;padding:10px 12px;border-bottom:1px solid var(--ay-border);flex-shrink:0;}
    .ay-bar{background:var(--ay-surface);position:relative;}
    .ay-cmenu{position:absolute;top:100%;left:8px;right:8px;margin-top:4px;z-index:60;pointer-events:auto;background:var(--ay-surface);border:1px solid var(--ay-border);border-radius:9px;box-shadow:0 12px 40px rgba(0,0,0,.5);padding:6px;display:flex;flex-direction:column;gap:2px;max-height:70vh;overflow:auto;}
    .ay-cmenu input{background:var(--ay-bg);color:var(--ay-text);border:1px solid var(--ay-border);border-radius:7px;padding:6px 9px;font-size:12.5px;outline:none;min-width:0;}
    .ay-cmenu input:focus{border-color:var(--ay-accent);}
    .ay-cm-item{color:var(--ay-text);padding:7px 10px;border-radius:6px;cursor:pointer;font-size:12.5px;display:flex;gap:8px;align-items:baseline;}
    .ay-cm-item:hover,.ay-cm-item.sel{background:var(--ay-surface2);}
    .ay-cm-item.danger{color:var(--ay-danger,#e5736f);}
    .ay-cm-item small{color:var(--ay-muted);overflow:hidden;text-overflow:ellipsis;white-space:nowrap;}
    .ay-cm-sep{height:1px;background:var(--ay-border);margin:3px 0;}
    .ay-cm-row{display:flex;gap:6px;align-items:center;padding:2px 0;}
    .ay-cm-row span{flex:1;font-size:12.5px;}
    .ay-bar select{flex:1;min-width:60px;text-overflow:ellipsis;background:var(--ay-bg);color:var(--ay-text);border:1px solid var(--ay-border);border-radius:7px;padding:7px 10px;font-size:12.5px;cursor:pointer;color-scheme:dark;}
    .ay-bar select option{background:var(--ay-surface);color:var(--ay-text);}
    .ay-bar select option:checked{background:var(--ay-accent);color:#fff;}
    .ay-btn{background:var(--ay-surface);color:var(--ay-text);border:1px solid var(--ay-border);border-radius:7px;padding:7px 11px;cursor:pointer;font-size:12.5px;transition:background .12s,border-color .12s,transform .06s;}
    /* Toggle button in its ON state (e.g. auto-graph enabled). */
    .ay-btn.ay-on{background:var(--ay-accent);color:#fff;border-color:var(--ay-accent);}
    .ay-btn.ay-on:hover{background:var(--ay-accent2);}
    .ay-btn:hover{border-color:var(--ay-accent);}
    .ay-btn:active{transform:translateY(1px);}
    .ay-btn.ay-send{background:var(--ay-accent);color:#fff;border-color:var(--ay-accent);border-radius:7px;padding:9px 18px;font-weight:600;}
    .ay-icon-btn{display:inline-flex;align-items:center;justify-content:center;gap:6px;}
    .ay-icon-btn svg{width:17px;height:17px;display:block;flex-shrink:0;}
    .ay-btn-label{font-size:12.5px;line-height:1;}
    .ay-btn.ay-send:hover{background:var(--ay-accent2);}
    .ay-btn.ay-stop{background:var(--ay-danger);color:#fff;border-color:var(--ay-danger);border-radius:7px;}
    .ay-btn.ay-stop:hover{filter:brightness(1.06);}
    .ay-log{flex:1;min-height:0;overflow-y:auto;padding:14px;display:flex;flex-direction:column;gap:10px;}
    /* Log children are flex items in a column; without this they shrink to fit the
       panel (collapsing tool/step boxes to a sliver) instead of overflowing into
       the scroll area. Pin their height so the log scrolls as it grows. */
    .ay-log>*{flex-shrink:0;}
    .ay-msg{padding:10px 13px;border-radius:9px;max-width:92%;word-wrap:break-word;line-height:1.5;}
    .ay-user{background:var(--ay-accent-soft);border:1px solid rgba(111,151,255,.30);align-self:flex-end;}
    .ay-assistant{background:var(--ay-surface);border:1px solid var(--ay-border);align-self:flex-start;}
    .ay-system{background:transparent;color:var(--ay-muted);font-size:12px;align-self:center;text-align:center;max-width:100%;padding:2px 8px;}
    .ay-ask{background:var(--ay-accent-soft);color:var(--ay-text);border:1px solid rgba(111,151,255,.35);border-left:4px solid var(--ay-accent);align-self:stretch;max-width:100%;}
    .ay-code{white-space:pre-wrap;font-family:ui-monospace,SFMono-Regular,monospace;background:var(--ay-code);padding:2px 5px;border-radius:6px;font-size:12px;}
    .ay-msg code{background:var(--ay-code);border:1px solid var(--ay-border);border-radius:5px;padding:0 4px;font-size:12px;}
    ${CHOICES_CSS}
    .ay-link{color:var(--ay-accent);text-decoration:underline;}
    .ay-link:hover{color:var(--ay-accent2);}
    /* "Working" marker: an animated "..." shown from the moment a turn starts
       (user hits Enter) until it finishes, pinned to the bottom of the log. The
       dots are cycled in JS (setInterval), not CSS — @keyframes weren't rendering
       inside this ComfyUI sidebar panel. */
    .ay-working{align-self:flex-start;padding:2px 13px 8px;}
    .ay-working .ay-dots{font-family:ui-monospace,SFMono-Regular,monospace;font-size:22px;line-height:1;font-weight:700;letter-spacing:3px;color:var(--ay-muted);display:inline-block;min-width:34px;}
    /* Cards, drawn the way the memory viewer draws a memory: a surface, a hairline
       border, and a 4px left edge whose colour says whose card it is. */
    .ay-step{border:1px solid var(--ay-border);border-left:4px solid var(--ay-muted);border-radius:9px;background:var(--ay-surface);overflow:hidden;align-self:stretch;}
    .ay-step>summary{cursor:pointer;padding:7px 11px;color:var(--ay-muted);font-weight:600;font-size:12px;list-style:none;display:flex;align-items:center;gap:7px;min-width:0;}
    .ay-step>summary::-webkit-details-marker{display:none;}
    .ay-step>summary::before{content:"▸";opacity:.6;flex-shrink:0;}
    .ay-step[open]>summary::before{content:"▾";}
    .ay-step .ay-step-body{padding:8px 12px;white-space:pre-wrap;font-family:ui-monospace,SFMono-Regular,monospace;font-size:11px;color:var(--ay-muted);max-height:240px;overflow:auto;word-break:break-word;border-top:1px solid var(--ay-border);background:var(--ay-code);}
    /* A tool call: edged and chipped in the colour of the agent that made it, and
       packed tighter when several follow one another. --ay-agent is set per card. */
    .ay-step.ay-tool{border-left-color:var(--ay-agent,var(--ay-accent));}
    .ay-step.ay-tool>summary{color:var(--ay-text);font-weight:500;}
    .ay-tool+.ay-tool{margin-top:-6px;}
    .ay-agent{display:inline-flex;align-items:center;gap:5px;background:var(--ay-surface2);border-radius:999px;padding:1px 8px 1px 6px;font-size:11px;font-weight:500;color:var(--ay-muted);flex-shrink:0;}
    .ay-agent .ay-dot{width:8px;height:8px;border-radius:50%;background:var(--ay-agent,var(--ay-accent));}
    .ay-tname{font-family:ui-monospace,SFMono-Regular,monospace;font-size:12px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;min-width:0;}
    .ay-tstate{margin-left:auto;padding-left:6px;color:var(--ay-muted);flex-shrink:0;}
    .ay-tool.ay-done .ay-tstate{color:var(--ay-ok);}
    .ay-tool.ay-failed{border-left-color:var(--ay-danger);}
    .ay-tool.ay-failed .ay-tstate{color:var(--ay-danger);}
    .ay-kv+.ay-kv{margin-top:8px;}
    .ay-kv-key{display:block;font-family:ui-sans-serif,system-ui,sans-serif;font-size:10.5px;text-transform:uppercase;letter-spacing:.05em;color:var(--ay-muted);margin-bottom:2px;}
    .ay-kv-val{margin:0;white-space:pre-wrap;word-break:break-word;font:inherit;color:var(--ay-text);}
    .ay-step.ay-console{border-left-color:#7f9cc9;}
    .ay-step.ay-console>summary{color:#a9bddb;}
    /* The run: what the executor is doing, docked above the composer while the turn
       runs and filed into the conversation when it ends: after the turn's last
       step, ahead of the agent's closing words. */
    .ay-rundock{display:flex;flex-direction:column;}
    .ay-rundock-slot{display:flex;flex-direction:column;}
    .ay-shotbar{display:flex;flex-direction:column;gap:5px;padding:6px 12px;border-bottom:1px solid var(--ay-border);background:var(--ay-surface);flex-shrink:0;}
    .ay-planhead{display:flex;flex-wrap:wrap;gap:5px;align-items:center;}
    .ay-planchips{display:flex;flex-wrap:wrap;gap:5px;}
    .ay-planline{flex:1;min-width:0;text-align:left;background:transparent;border:0;padding:1px 0;color:var(--ay-text);font-size:11.5px;cursor:pointer;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;}
    .ay-planline[hidden],.ay-planbody[hidden]{display:none;}
    .ay-planline:hover{color:var(--ay-accent,#6f97ff);}
    .ay-planbody{display:flex;flex-direction:column;gap:1px;max-height:38vh;overflow-y:auto;padding-bottom:2px;}
    .ay-plangroup{font-size:10.5px;text-transform:uppercase;letter-spacing:.04em;opacity:.7;margin-top:5px;background:transparent;border:0;color:var(--ay-text);text-align:left;padding:0;}
    button.ay-plangroup{cursor:pointer;}
    button.ay-plangroup:hover,.ay-plangroup.ay-on{opacity:1;color:var(--ay-accent,#6f97ff);}
    .ay-planrow{display:flex;gap:6px;align-items:baseline;background:transparent;border:0;border-radius:5px;color:var(--ay-text);font-size:11.5px;text-align:left;padding:2px 4px;cursor:pointer;}
    .ay-planrow:hover{background:rgba(111,151,255,.12);}
    .ay-planmark{width:1.1em;text-align:center;flex-shrink:0;}
    .ay-planname{flex:1;min-width:0;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;}
    .ay-plannote{opacity:.65;white-space:nowrap;font-size:10.5px;}
    .ay-planrow[data-state="approved"] .ay-planmark{color:#6fcf8f;}
    .ay-planrow[data-state="waiting"] .ay-planmark,.ay-planrow[data-state="waiting"] .ay-plannote{color:#ffcf6f;opacity:1;}
    .ay-planrow[data-changed="1"] .ay-planmark,.ay-planrow[data-changed="1"] .ay-plannote{color:#ff9f6f;opacity:1;}
    .ay-planrow[data-state="pending"] .ay-planname{opacity:.6;}
    .ay-planprophead{display:flex;align-items:center;gap:6px;}
    .ay-planprophead>span{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;}
    .ay-planclose{background:transparent;border:0;color:var(--ay-text);opacity:.6;cursor:pointer;font-size:10.5px;padding:0 2px;}
    .ay-planclose:hover{opacity:1;color:var(--ay-accent,#6f97ff);}
    .ay-planrow.ay-planstep{cursor:default;}
    .ay-planrow.ay-planstep .ay-planname{white-space:normal;}
    .ay-planrow.ay-planstep .ay-planmark{width:auto;min-width:1.4em;text-align:right;opacity:.7;}
    .ay-shotbar[hidden]{display:none;}
    .ay-shotchip{background:transparent;color:var(--ay-text);border:1px solid var(--ay-border);border-radius:999px;padding:2px 9px;font-size:11.5px;cursor:pointer;white-space:nowrap;}
    .ay-shotchip:hover{border-color:var(--ay-accent,#6f97ff);}
    .ay-shotchip.ay-shotstop{border-color:#a5484e;color:#ffb3b8;}
    .ay-shotchip.ay-on{border-color:var(--ay-accent,#6f97ff);background:rgba(111,151,255,.15);}
    .ay-rundock[hidden],.ay-run-anchor,.ay-run [hidden]{display:none !important;}
    .ay-step.ay-run{border-left-color:var(--ay-accent);}
    .ay-step.ay-run.ay-done{border-left-color:var(--ay-ok);}
    .ay-step.ay-run.ay-failed{border-left-color:var(--ay-danger);}
    .ay-run>summary{flex-wrap:wrap;color:var(--ay-text);font-weight:500;row-gap:6px;}
    .ay-livedot{width:8px;height:8px;border-radius:50%;background:var(--ay-muted);flex-shrink:0;}
    .ay-run.ay-live .ay-livedot{background:var(--ay-accent);box-shadow:0 0 0 3px var(--ay-accent-soft);}
    .ay-run.ay-done .ay-livedot{background:var(--ay-ok);}
    .ay-run.ay-failed .ay-livedot{background:var(--ay-danger);}
    .ay-run-text{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;}
    .ay-run-count{color:var(--ay-muted);font-variant-numeric:tabular-nums;font-weight:600;flex-shrink:0;}
    .ay-bar-track{flex-basis:100%;height:4px;border-radius:4px;background:var(--ay-surface2);overflow:hidden;}
    .ay-bar-fill{height:100%;width:0;background:var(--ay-accent);transition:width .3s;}
    .ay-run.ay-done .ay-bar-fill{background:var(--ay-ok);}
    .ay-run.ay-failed .ay-bar-fill{background:var(--ay-danger);}
    .ay-run-body{border-top:1px solid var(--ay-border);background:var(--ay-code);padding:8px 12px;display:flex;flex-direction:column;gap:8px;max-height:260px;overflow:auto;}
    .ay-run-steps{display:flex;flex-direction:column;gap:2px;font-family:ui-monospace,SFMono-Regular,monospace;font-size:11px;color:var(--ay-muted);}
    .ay-run-step{white-space:pre-wrap;word-break:break-word;}
    .ay-run-step:last-child{color:var(--ay-text);}
    .ay-run-outs{display:flex;flex-direction:column;gap:3px;}
    .ay-run-out{display:flex;gap:7px;align-items:center;font-size:12px;background:var(--ay-surface);border:1px solid var(--ay-border);border-radius:7px;padding:3px 8px;}
    .ay-run-out-name{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-family:ui-monospace,SFMono-Regular,monospace;font-size:11.5px;}
    .ay-run-out-note{color:var(--ay-muted);font-size:11px;flex-shrink:0;}
    .ay-run-console>summary{cursor:pointer;font-size:11.5px;color:#a9bddb;list-style:none;}
    .ay-run-console>summary::-webkit-details-marker{display:none;}
    .ay-con-body{margin-top:4px;white-space:pre-wrap;word-break:break-word;font-family:ui-monospace,SFMono-Regular,monospace;font-size:11px;color:var(--ay-muted);max-height:160px;overflow:auto;}
    .ay-out{align-self:flex-start;max-width:min(100%,340px);padding:6px;background:var(--ay-surface);
      border:1px solid var(--ay-border, rgba(255,255,255,.08));border-radius:8px;}
    .ay-out-media{display:block;max-width:100%;max-height:300px;border-radius:5px;background:#000;}
    img.ay-out-media{cursor:zoom-in;}
    .ay-out-sound{width:min(100%,340px);box-sizing:border-box;}
    .ay-out-audio{display:none;}
    .ay-snd{display:flex;align-items:center;gap:6px;height:28px;padding:0 2px;user-select:none;}
    .ay-snd-btn{flex:0 0 auto;display:flex;align-items:center;justify-content:center;width:24px;height:24px;padding:0;border-radius:50%;border:1px solid var(--ay-border);background:var(--ay-bg);color:var(--ay-text);cursor:pointer;}
    .ay-snd-btn:hover{border-color:var(--ay-accent);color:var(--ay-accent);}
    .ay-snd-play{width:26px;height:26px;background:var(--ay-accent);border-color:var(--ay-accent);color:#fff;}
    .ay-snd-play:hover{color:#fff;filter:brightness(1.12);}
    .ay-snd-play svg{margin-left:1px;}
    .ay-snd.playing .ay-snd-play svg{margin-left:0;}
    .ay-snd-bar{position:relative;flex:1;min-width:60px;height:18px;cursor:pointer;touch-action:none;outline:none;}
    .ay-snd-track{position:absolute;left:0;right:0;top:7px;height:4px;border-radius:2px;background:var(--ay-border);overflow:hidden;}
    .ay-snd-fill{height:100%;width:0;background:var(--ay-accent);}
    .ay-snd-head{position:absolute;top:3px;left:0;width:12px;height:12px;margin-left:-6px;border-radius:50%;background:var(--ay-text);box-shadow:0 0 0 2px var(--ay-surface);pointer-events:none;}
    .ay-snd-bar:focus-visible .ay-snd-head,.ay-snd.seeking .ay-snd-head{background:var(--ay-accent);}
    .ay-snd-time{flex:0 0 auto;min-width:64px;text-align:right;font-size:11px;color:var(--ay-muted);font-family:ui-monospace,monospace;font-variant-numeric:tabular-nums;}
    .ay-snd.broken .ay-snd-btn,.ay-snd.broken .ay-snd-bar{opacity:.4;pointer-events:none;}
    .ay-out-label{font-size:11px;color:var(--ay-muted);padding:5px 2px 0;font-family:ui-monospace,monospace;
      white-space:nowrap;overflow:hidden;text-overflow:ellipsis;}
    .ay-usage{font-size:11px;color:var(--ay-muted);padding:4px 2px 0;font-family:ui-monospace,monospace;
      white-space:nowrap;overflow:hidden;text-overflow:ellipsis;font-variant-numeric:tabular-nums;}
    .ay-status{font-size:11px;color:var(--ay-muted);padding:2px 12px;font-family:ui-monospace,monospace;align-self:center;}
    .ay-inwrap{border-top:1px solid var(--ay-border);padding:10px 12px;display:flex;flex-direction:column;gap:8px;flex-shrink:0;position:relative;background:var(--ay-bg);}
    .ay-attach{display:flex;flex-wrap:wrap;gap:5px;}
    .ay-chip{background:var(--ay-surface2);border:1px solid var(--ay-border);border-radius:999px;padding:3px 9px;font-size:11px;color:var(--ay-text);}
    /* Live read-out of the canvas selection. Capped in height so selecting half a
       graph scrolls here instead of squeezing the message field off screen. */
    .ay-selbar{display:none;flex-wrap:wrap;gap:5px;align-items:center;max-height:66px;overflow-y:auto;}
    .ay-selbar .ay-selcount{font-size:11px;color:var(--ay-muted);font-weight:600;}
    .ay-selbar .ay-selchip{background:transparent;border-color:rgba(150,175,220,.35);color:#9db8de;}
    .ay-selbar .ay-selmore{font-size:11px;color:var(--ay-muted);}
    /* Prompt loop: every prompt version this conversation has written, newest last.
       Click one to put it back on the canvas. Scrolls sideways rather than wrapping —
       it is a timeline, and a timeline that reflows loses its order at a glance. */
    .ay-vbar{display:none;gap:5px;align-items:center;overflow-x:auto;padding-bottom:2px;}
    .ay-vbar .ay-vlabel{font-size:11px;color:var(--ay-muted);font-weight:600;flex-shrink:0;}
    .ay-vchip{background:var(--ay-surface2);border:1px solid var(--ay-border);border-radius:999px;
      padding:3px 9px;font-size:11px;color:var(--ay-text);cursor:pointer;flex-shrink:0;
      font-family:ui-monospace,monospace;}
    .ay-vchip:hover{border-color:#6f97ff;}
    .ay-vchip.ay-vnow{border-color:#6f97ff;color:#cfe0ff;font-weight:650;}
    /* A version nobody has queued yet: it is on the canvas, no render came back. */
    .ay-vchip.ay-vdry{opacity:.62;}
    .ay-inrow{display:flex;gap:8px;align-items:flex-end;--ay-composer-h:40px;}
    /* The message field and the buttons beside it share ONE height so nothing sits
       higher than its neighbours. The field's vertical padding is chosen so a single
       line of text fits inside that height (13.5px x 1.5 line + 2px border + 2x8px
       padding = 38.25px, under the 40px floor), and when it grows past one line the
       buttons stay pinned to the bottom via align-items:flex-end. */
    .ay-inrow .ay-btn{height:var(--ay-composer-h);box-sizing:border-box;display:inline-flex;align-items:center;justify-content:center;flex-shrink:0;}
    .ay-input{flex:1;resize:none;min-height:var(--ay-composer-h);max-height:150px;box-sizing:border-box;background:var(--ay-surface);color:var(--ay-text);border:1px solid var(--ay-border);border-radius:9px;padding:8px 13px;font-family:inherit;font-size:13.5px;line-height:1.5;outline:none;transition:border-color .12s;}
    .ay-input:focus{border-color:rgba(111,151,255,.55);}
    .ay-input::placeholder{color:var(--ay-muted);}
    .ay-modelbar{display:flex;flex-wrap:wrap;align-items:center;gap:6px 7px;padding:8px 12px 10px;border-top:1px solid var(--ay-border);flex-shrink:0;background:var(--ay-bg);}
    .ay-mlabel{color:var(--ay-muted);font-size:11.5px;flex-shrink:0;}
    .ay-modelbar select{min-width:0;max-width:100%;text-overflow:ellipsis;background:var(--ay-surface);color:var(--ay-text);border:1px solid var(--ay-border);border-radius:7px;padding:6px 9px;font-size:12px;cursor:pointer;transition:border-color .12s;}
    .ay-modelbar select:hover{border-color:rgba(111,151,255,.45);}
    .ay-modelbar select:disabled{opacity:.45;cursor:not-allowed;}
    .ay-modelbar .ay-combo{background:var(--ay-surface);color:var(--ay-text);border:1px solid var(--ay-border);border-radius:7px;padding:6px 9px;font-size:12px;transition:border-color .12s;}
    .ay-modelbar .ay-combo:hover,.ay-modelbar .ay-combo:focus-within{border-color:rgba(111,151,255,.45);}
    /* Both pickers keep a usable floor and shrink in proportion (the model name gets
       the larger share); when the two floors no longer fit beside the label, the
       target drops to its own line instead of squeezing the model picker to a sliver. */
    .ay-mmodel{flex:2 1 150px;min-width:110px;}
    .ay-modelbar .ay-mtarget{flex:1 1 110px;min-width:96px;}
    .ay-modelbar .ay-combo,.ay-modelbar select{box-sizing:border-box;}
    .ay-pop{position:absolute;bottom:100%;left:12px;right:12px;margin-bottom:6px;background:var(--ay-surface);border:1px solid var(--ay-border);border-radius:9px;box-shadow:0 12px 40px rgba(0,0,0,.5);z-index:50;max-height:280px;overflow:auto;display:none;}
    .ay-pop-item{padding:8px 12px;cursor:pointer;display:flex;gap:10px;align-items:baseline;}
    .ay-pop-item:hover,.ay-pop-item.sel{background:var(--ay-surface2);}
    .ay-pop-item.sel{box-shadow:inset 3px 0 0 var(--ay-accent);}
    .ay-pop-name{font-family:ui-monospace,monospace;color:var(--ay-accent);min-width:130px;font-size:12.5px;}
    .ay-pop-desc{color:var(--ay-muted);font-size:12px;}
    .ay-log::-webkit-scrollbar,.ay-step-body::-webkit-scrollbar,.ay-pop::-webkit-scrollbar,.ay-run-body::-webkit-scrollbar,.ay-con-body::-webkit-scrollbar{width:8px;height:8px;}
    .ay-log::-webkit-scrollbar-thumb,.ay-step-body::-webkit-scrollbar-thumb,.ay-pop::-webkit-scrollbar-thumb,.ay-run-body::-webkit-scrollbar-thumb,.ay-con-body::-webkit-scrollbar-thumb{background:var(--ay-surface2);border-radius:8px;}
    /* Queued messages (typed while a turn is running; auto-sent on completion). */
    .ay-queue{display:flex;flex-direction:column;gap:5px;}
    .ay-qchip{display:flex;gap:8px;align-items:center;background:var(--ay-accent-soft);border:1px solid rgba(111,151,255,.30);border-radius:7px;padding:5px 10px;font-size:12px;color:var(--ay-text);}
    .ay-qchip .ay-qtext{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;}
    .ay-qchip .ay-qx{cursor:pointer;color:var(--ay-muted);flex-shrink:0;}
    .ay-qchip .ay-qx:hover{color:var(--ay-text);}
    .ay-qchip .ay-qnow{cursor:pointer;color:var(--ay-accent);flex-shrink:0;font-weight:700;line-height:1;}
    .ay-qchip .ay-qnow:hover{color:var(--ay-text);}
    /* Offline overlay — dims + blocks the whole panel while the host is down,
       leaving only the "Start server" button actionable. */
    /* position:fixed, with its box set from the panel's on-screen rectangle by
       _positionOffline(). Absolute + inset:0 centred the card in the PANEL, which is
       as tall as its content — so the button drifted somewhere down the conversation
       instead of sitting in the middle of the screen. border-box: with its 28px
       padding on top of the panel's width and height it stuck out 56px past the
       panel's right and bottom edges. The card never gets wider than the panel, and
       in a panel shorter than the card the overlay scrolls ("safe center" keeps the
       card's top reachable) instead of the card spilling over the panels around it. */
    .ay-offline-panel{position:fixed;z-index:200;box-sizing:border-box;display:none;flex-direction:column;align-items:center;justify-content:safe center;gap:14px;padding:16px;overflow:auto;text-align:center;background:rgba(21,23,28,.86);backdrop-filter:blur(2px);}
    .ay-offline-card{box-sizing:border-box;width:min(340px,100%);flex-shrink:0;display:flex;flex-direction:column;align-items:center;gap:12px;background:var(--ay-surface);border:1px solid var(--ay-border);border-radius:9px;padding:20px 18px;box-shadow:0 16px 48px rgba(0,0,0,.5);}
    .ay-offline-card .ay-offline-icon{font-size:30px;line-height:1;}
    .ay-offline-card .ay-offline-title{font-weight:600;font-size:15px;color:var(--ay-text);}
    .ay-offline-card .ay-offline-msg{font-size:12.5px;color:var(--ay-muted);line-height:1.55;}
    .ay-offline-card .ay-start{background:var(--ay-accent);color:#fff;border:none;border-radius:7px;padding:10px 22px;font-weight:600;font-size:13px;cursor:pointer;transition:background .12s;}
    .ay-offline-card .ay-start:hover{background:var(--ay-accent2);}
    .ay-offline-card .ay-start:disabled{opacity:.55;cursor:default;}
    /* Toast host lives on <body> (outside .ay-wrap) so notifications pop even when
       the agentY tab isn't the active sidebar — hence self-contained colors. */
    .ay-toast-host{position:fixed;top:16px;right:16px;z-index:100000;display:flex;flex-direction:column;gap:10px;max-width:340px;pointer-events:none;}
    .ay-toast{pointer-events:auto;background:#1e2128;color:#e6e8ec;border:1px solid #2c313b;border-left:4px solid #6f97ff;border-radius:9px;padding:12px 14px;box-shadow:0 12px 40px rgba(0,0,0,.5);font-family:ui-sans-serif,system-ui,-apple-system,"Segoe UI",sans-serif;font-size:13px;line-height:1.45;cursor:default;opacity:0;transform:translateX(12px);transition:opacity .18s ease,transform .18s ease;}
    .ay-toast.ay-in{opacity:1;transform:translateX(0);}
    .ay-toast.ay-success{border-left-color:#7bd88f;}
    .ay-toast.ay-error{border-left-color:#e5736f;}
    .ay-toast .ay-toast-title{font-weight:600;margin-bottom:2px;display:flex;align-items:center;gap:7px;}
    .ay-toast .ay-toast-body{color:#c3c8d0;}
    .ay-toast .ay-toast-link{display:inline-block;margin-top:6px;color:#6f97ff;text-decoration:underline;font-size:12px;cursor:pointer;}
    .ay-toast .ay-toast-x{position:absolute;top:8px;right:10px;color:#9aa0aa;cursor:pointer;font-size:13px;line-height:1;}
    `;
    document.head.append(el("style", { id: "agentY-chat-styles", textContent: css }));
  }

  // ── DOM ────────────────────────────────────────────────────────────────────
  _build() {
    const wrap = el("div", { className: "ay-wrap" });

    // top bar: thread selector + new + delete. Button glyphs are Lucide SVGs
    // assigned in iconsUI.json; the emoji passed to setButtonIcon is the fallback
    // shown until the icons load (or if that fetch fails).
    this.threadSel = el("select", { title: "Conversation" });
    this.threadSel.addEventListener("change", () => this.openThread(this.threadSel.value));
    // New / rename / delete / search / manage live in this menu, not in bar buttons.
    this.convMenuBtn = el("button", { className: "ay-btn", textContent: "⋯",
      title: "Conversations: new, rename, delete, search, manage" });
    this.convMenuBtn.addEventListener("click", (e) => { e.stopPropagation(); this._toggleConvMenu(); });
    // Undo: takes the conversation — and the canvas, when it can tell that is
    // safe — back to before the agent's last step.
    this.undoBtn = el("button", { className: "ay-btn", title: "Undo the agent's last step" });
    setButtonIcon(this.undoBtn, "undoStep", "↩");
    this.undoBtn.addEventListener("click", () => this.undoLastStep());
    // The plan of a pipeline run: opens the list of its stages under the bar (see
    // _refreshShotBar). It took the place of the auto-graph toggle, which is a
    // setting and lives with the others (Settings ▸ Canvas). The viewers — message
    // history, long-term memory, project memory, token usage — are in the agentY
    // Settings modal too (agent_settings.js), opened via window.agentYOpen*.
    this.planBtn = el("button", { className: "ay-btn", title: "Plan — the stages of this pipeline run" });
    setButtonIcon(this.planBtn, "plan", "☰");
    this.planBtn.addEventListener("click", () => this._togglePlan());
    // Prompt loop: the agent writes each prompt into one node on the canvas and you
    // queue it yourself. Per conversation, so two threads can be refining two
    // different prompts; the strip above the composer is this loop's history.
    this.loopBtn = el("button", { className: "ay-btn", title: "Prompt loop" });
    setButtonIcon(this.loopBtn, "promptLoop", "✍");
    this.loopBtn.addEventListener("click", () => this._togglePromptLoop());
    wrap.append(el("div", { className: "ay-bar" },
      [this.threadSel, this.convMenuBtn, this.undoBtn, this.planBtn, this.loopBtn]));
    // The run on screen: one line always, the stages when opened (_refreshShotBar).
    this.planLineEl = el("button", { className: "ay-planline",
      title: "Show or hide the stages of this run" });
    this.planLineEl.addEventListener("click", () => this._togglePlan());
    this.planChipsEl = el("div", { className: "ay-planchips" });
    this.planBodyEl = el("div", { className: "ay-planbody", hidden: true });
    this.shotBar = el("div", { className: "ay-shotbar", hidden: true },
      [el("div", { className: "ay-planhead" }, [this.planLineEl, this.planChipsEl]), this.planBodyEl]);
    wrap.append(this.shotBar);

    // message log — the on-screen conversation's (see _makeCtx; _show swaps it).
    wrap.append(this.logEl);

    // input area
    this.attachEl = el("div", { className: "ay-attach" });
    this.selBarEl = el("div", { className: "ay-selbar" });
    this.vBarEl = el("div", { className: "ay-vbar" });
    this.queueEl = el("div", { className: "ay-queue" });
    this.runDock = el("div", { className: "ay-rundock", hidden: true });
    this.runDock.append(this._viewCtx.dockEl);  // each conversation docks its own run card
    this.pop = el("div", { className: "ay-pop" });
    this.input = el("textarea", { className: "ay-input", placeholder: "Message agentY…  (type / for commands)" });
    this.input.addEventListener("input", () => this._onInput());
    this.input.addEventListener("keydown", (e) => this._onKeydown(e));

    const attachBtn = el("button", { className: "ay-btn", title: "Attach image" });
    setButtonIcon(attachBtn, "attach", "📎");
    this.fileInput = el("input", { type: "file", accept: "image/*", multiple: true, style: { display: "none" } });
    this.fileInput.addEventListener("change", () => this._onFiles());
    attachBtn.addEventListener("click", () => this.fileInput.click());

    this.sendBtn = el("button", { className: "ay-btn ay-send", title: "Send" });
    setButtonIcon(this.sendBtn, "send", "Send");
    this.sendBtn.addEventListener("click", () => this._onSendBtn());

    const inrow = el("div", { className: "ay-inrow" }, [attachBtn, this.input, this.sendBtn]);
    // What the turn has spent so far - filled by "usage" events while it runs,
    // and left showing the turn's total until the next one starts.
    this.usageEl = el("div", { className: "ay-usage", hidden: true,
      title: "Tokens used by this turn so far, all agents together, and how long it has run" });
    const inwrap = el("div", { className: "ay-inwrap" },
      [this.pop, this.runDock, this.queueEl, this.vBarEl, this.selBarEl, this.attachEl,
       inrow, this.usageEl, this.fileInput]);
    wrap.append(inwrap);
    // `#` opens the canvas-tag menu here as it does in a hook prompt. Its key
    // handler runs in the capture phase, so Enter/Tab/arrows/Esc are taken before
    // _onKeydown sees them: a pick never sends the message. The menu sits over the
    // composer and is bounded to its width, which is the panel's (the mount element
    // has no height, so nothing else is a usable anchor).
    registerTagBox(this.input, { inserts: "name", anchor: "above", within: inwrap });
    this._startSelectionIndicator();

    // model quick-switch bar (bottom)
    wrap.append(this._buildModelBar());

    // Offline overlay (shown when the agentY host is unreachable): dims the whole
    // panel and offers a single "Start server" button. Built once, hidden by
    // default; _setHostUp() toggles it.
    wrap.append(this._buildOfflinePanel());

    // Once iconsUI.json loads, swap every button's fallback glyph for its Lucide
    // SVG (no-op if already applied synchronously above / if the fetch failed).
    iconsReady.then(() => applyIcons(wrap));

    // Keep the built DOM detached; mount() re-parents it into the live sidebar.
    this.wrap = wrap;

    // The offline overlay is position:fixed, so it has to be re-measured whenever
    // the panel's on-screen rectangle can move: window resize, page scroll, or the
    // sidebar being dragged wider. Capture-phase scroll catches inner scrollers too.
    const reposition = () => this._positionOffline();
    window.addEventListener("resize", reposition);
    window.addEventListener("scroll", reposition, true);
    if (window.ResizeObserver) {
      this._wrapRO = new ResizeObserver(reposition);
      this._wrapRO.observe(wrap);
    }
  }

  // ── model quick-switch bar ───────────────────────────────────────────────────
  _buildModelBar() {
    this.targetSel = el("select", { className: "ay-mtarget", title: "Which agent(s) to switch" });
    for (const [val, label] of MODEL_TARGETS) {
      this.targetSel.append(el("option", { value: val, textContent: label }));
    }
    this.modelSel = el("select", { className: "ay-mmodel", title: "Switch model" });
    // Seed with the static presets; _loadModels() replaces this at startup with
    // the vendors/models actually available (Ollama installed list, and
    // Anthropic/DashScope only when their API key is set).
    this._populateModelSelect(MODEL_PRESETS);
    this.modelSel.addEventListener("change", () => this._applyModel());
    return el("div", { className: "ay-modelbar" }, [
      el("span", { className: "ay-mlabel", textContent: "Model" }),
      // Typeable: click it and type part of a model's name (agent_combo.js).
      searchableSelect(this.modelSel, { placeholder: "Type a model name…" }),
      this.targetSel,
    ]);
  }

  // ── offline overlay + host-up state ──────────────────────────────────────────
  _buildOfflinePanel() {
    this._offlineMsg = el("div", { className: "ay-offline-msg", innerHTML: mdToHtml(offlineMsg()) });
    this._offlineIcon = el("div", { className: "ay-offline-icon", textContent: "🔌" });
    this._offlineTitle = el("div", { className: "ay-offline-title", textContent: offlineTitle() });
    this._startBtn = el("button", { className: "ay-start", textContent: "▶  Start server" });
    this._startBtn.addEventListener("click", () => this._startHost());
    // A refusal is fixed by reloading this tab (the token is read from ComfyUI at
    // page load), never by starting another host.
    this._reloadBtn = el("button", { className: "ay-start", textContent: "⟳  Reload ComfyUI" });
    this._reloadBtn.addEventListener("click", () => location.reload());
    const card = el("div", { className: "ay-offline-card" }, [
      this._offlineIcon,
      this._offlineTitle,
      this._offlineMsg,
      this._startBtn,
      this._reloadBtn,
    ]);
    this.offlineEl = el("div", { className: "ay-offline-panel" }, [card]);
    this._refreshOfflineFace();
    return this.offlineEl;
  }

  // Reflect host reachability in the UI: while down, the overlay dims + blocks
  // every control except its "Start server" button; coming back up hides it.
  // Size/position the fixed overlay onto whatever part of the panel is on screen,
  // so its card is centred in the VIEWPORT rather than in the conversation.
  //
  // The panel may live in ANOTHER window: the Image Viewer's undock moves it into a
  // popout document. There the main window's innerHeight is the wrong clamp, and
  // neither the main window's resize/scroll listeners nor its ResizeObserver hear
  // the popout being resized, so the overlay kept the size it had when it was first
  // shown (too narrow/short, or hanging over the edge). So measure against the
  // panel's own window, and while the overlay is up follow the panel with that
  // window's animation frames (cheap: two rect reads, a write only on change).
  _positionOffline() {
    if (!this.offlineEl || !this.wrap || this.offlineEl.style.display === "none") return;
    const win = this.wrap.ownerDocument?.defaultView || window;
    const v = visibleRect(this.wrap, this.mountEl, win);
    const r = { left: v.left, width: Math.max(0, v.right - v.left) };
    const top = v.top;
    const h = Math.max(0, v.bottom - v.top);
    // Compare with where the overlay actually IS, not with what was last written:
    // position:fixed is relative to the viewport only when no ancestor is
    // transformed (in the viewer's dock one can be), so move it by the difference.
    const st = this.offlineEl.style;
    const got = this.offlineEl.getBoundingClientRect();
    const off = (a, b) => Math.abs(a - b) > 0.5;
    if (off(got.width, r.width)) st.width = `${r.width}px`;
    if (off(got.height, h)) st.height = `${h}px`;
    if (off(got.left, r.left)) st.left = `${(parseFloat(st.left) || 0) + r.left - got.left}px`;
    if (off(got.top, top)) st.top = `${(parseFloat(st.top) || 0) + top - got.top}px`;
    this._followOffline(win);
  }

  // One pending tick at a time. The frame comes from the panel's window; a timer
  // backs it up because a frame asked of the main window never arrives while that
  // window is minimised, and the panel can be moved to the popout in between.
  _followOffline(win) {
    if (this._offlineTick) return;
    let raf = 0, timer = 0;
    const step = () => {
      try { win.cancelAnimationFrame(raf); } catch (_) { /* window closed */ }
      clearTimeout(timer);
      this._offlineTick = null;
      if (this._hostUp || !this.wrap?.isConnected) return;  // hidden or off screen: stop
      this._positionOffline();
    };
    try { raf = win.requestAnimationFrame(step); } catch (_) { /* window closing */ }
    timer = setTimeout(step, 250);
    this._offlineTick = step;
  }

  _setHostUp(up) {
    this._hostUp = up;
    if (!this.offlineEl) return;
    this.offlineEl.style.display = up ? "none" : "flex";
    if (!up) {
      this._positionOffline();
      // Reset the card to its default actionable state each time we go offline.
      if (this._startBtn) { this._startBtn.disabled = false; this._startBtn.textContent = "▶  Start server"; }
      this._refreshOfflineFace();
      // Refresh once the answer lands, in case this drew before it did.
      hostInfo().then(() => {
        if (this._offlineMsg && !this._startBtn?.disabled) this._refreshOfflineFace();
      });
    }
  }

  // Put the card into the state that matches WHY the panel is unusable.
  //
  // Two quite different faults reach this overlay and only one of them is "the
  // host isn't running". When the host is up and refusing us, offering to start
  // another one sends people to a console to launch a process that will fail on a
  // port already in use — and the thing that actually fixes it, reloading the tab,
  // is not on screen at all.
  _refreshOfflineFace() {
    const refused = hostRefusal();
    if (this._offlineMsg) this._offlineMsg.innerHTML = mdToHtml(offlineMsg());
    if (this._offlineTitle) this._offlineTitle.textContent = offlineTitle();
    if (this._offlineIcon) this._offlineIcon.textContent = refused ? "🔒" : "🔌";
    if (this._startBtn) this._startBtn.style.display = refused ? "none" : "";
    if (this._reloadBtn) this._reloadBtn.style.display = refused ? "" : "none";
  }

  // Ask the ComfyUI extension (same origin) to launch the host in a new console.
  // The reconnect watcher (already polling while we're offline) hides the overlay
  // and reloads the panel once the host answers.
  async _startHost() {
    await hostInfo();
    this._startBtn.disabled = true;
    this._startBtn.textContent = "Starting…";
    this._offlineMsg.innerHTML = mdToHtml(
      "Launching the agentY host — a " + (HOST_INFO.console || "console") + " window will open…");
    try {
      const r = await fetch(comfyBase() + "/agent/start_host", { method: "POST" });
      const j = await r.json().catch(() => ({}));
      if (!r.ok || !j.ok) {
        this._offlineMsg.innerHTML = mdToHtml(
          "Couldn't start it automatically: " + (j.error || ("HTTP " + r.status)) +
          "\n\nRun `" + (HOST_INFO.run_script || "run_agent.ps1") + "` in the agentY folder manually."
        );
        this._startBtn.disabled = false;
        this._startBtn.textContent = "▶  Start server";
        return;
      }
      this._offlineMsg.innerHTML = mdToHtml("Host starting… waiting for it to come online.");
      // The reconnect watcher is already running (we're offline); it'll flip us
      // back online when the host answers. Kick it in case it somehow isn't.
      this._startReconnect(!this.threadId);
    } catch (e) {
      this._offlineMsg.innerHTML = mdToHtml(
        "Couldn't reach ComfyUI to start the host: " + e +
        "\n\nMake sure the agentY-comfyuiConnect extension is installed, then restart ComfyUI."
      );
      this._startBtn.disabled = false;
      this._startBtn.textContent = "▶  Start server";
    }
  }

  // ── CLI status notices (memory init, model pulls, …) ─────────────────────────
  _saveStatusSeq() { try { localStorage.setItem(STATUS_SEQ_KEY, String(this._lastStatusSeq)); } catch (_) {} }
  _noteStatusSeq(seq) {
    if (typeof seq === "number" && seq > this._lastStatusSeq) { this._lastStatusSeq = seq; this._saveStatusSeq(); }
  }

  // Pull any status lines the panel hasn't shown yet (startup notices that predate
  // the connection, or lines emitted between turns). In-turn lines already arrived
  // live as `status_line` SSE events and advanced _lastStatusSeq, so `since` skips
  // them. If the host's counter is below ours it restarted → re-drain from 0.
  async _drainStatus() {
    if (!this._hostUp) return;
    try {
      let since = this._lastStatusSeq || 0;
      let r = await fetch(backendBase() + "/agentY/status?since=" + since, { cache: "no-store" });
      if (!r.ok) return;
      let snap = await r.json();
      if (typeof snap.seq === "number" && snap.seq < since) {
        this._lastStatusSeq = 0;
        r = await fetch(backendBase() + "/agentY/status?since=0", { cache: "no-store" });
        if (!r.ok) return;
        snap = await r.json();
      }
      for (const m of (snap.messages || [])) {
        this._sys(m.text);
        this._noteStatusSeq(m.seq);
      }
    } catch (_) {}
  }

  // ── background notifications (Magnific auto-drop, …) ──────────────────────────
  // Structured events that land BETWEEN turns (an async generation finishing
  // minutes after its turn ended). There's no live SSE stream while idle, so poll
  // on a timer; events that arrive live during a turn come through `_onEvent`'s
  // `notify` case and advance the same seq, so `since` dedupes the two paths.
  _saveNotifySeq() { try { localStorage.setItem(NOTIFY_SEQ_KEY, String(this._lastNotifySeq)); } catch (_) {} }
  _noteNotifySeq(seq) {
    if (typeof seq === "number" && seq > this._lastNotifySeq) { this._lastNotifySeq = seq; this._saveNotifySeq(); }
  }

  // Start (or re-arm) the idle poll. Called on connect and after every turn —
  // a turn may have queued a background generation whose completion lands minutes
  // later. The poll then stops itself once the host reports nothing pending (see
  // _drainNotifications), so an idle tab isn't hitting the endpoint forever.
  _startNotifyPoll() {
    // Drain once now. _drainNotifications arms the 8 s interval iff the host still
    // has a generation in flight, and stops it once nothing is pending — so the
    // idle tab isn't polling forever, yet a completion still lands promptly.
    this._drainNotifications();
    // Nothing is drained while this ComfyUI tab is hidden: a backgrounded tab
    // shouldn't hammer /agentY/notifications, and skipping keeps the drop landing
    // in the tab the user is actually looking at (see _drainNotifications). The
    // catch-up when they return is _onShown's job.
  }

  _armNotifyPoll() {
    if (this._notifyTimer) return;
    // 8 s is a good cadence while something is in flight: fast enough that a
    // finished render appears promptly, cheap enough to leave running.
    this._notifyTimer = setInterval(() => { this._drainNotifications(); }, 8000);
  }

  _stopNotifyPoll() {
    if (this._notifyTimer) { clearInterval(this._notifyTimer); this._notifyTimer = null; }
  }

  // ── canvas probes ───────────────────────────────────────────────────────────
  // One parked long-poll, for the life of the page. Not gated on document.hidden
  // like the notification poll is: a screenshot is worth taking precisely when
  // the user is looking somewhere else, because that is when they are reading it
  // in Slack.
  //
  // Nothing stops it, and nothing should. AgentChat is a page-lifetime singleton
  // (see the bottom of this file) so re-mounting cannot stack up loops, and a
  // host that goes away is handled by the loop's own backoff — which is also how
  // it notices the host is back. `start()` is idempotent.
  _startProbeLoop() {
    if (!this._probeLoop) this._probeLoop = new ProbeLoop(() => backendBase());
    this._probeLoop.start();
  }

  async _drainNotifications() {
    if (!this._hostUp) return;
    if (typeof document !== "undefined" && document.hidden) return;
    try {
      let since = this._lastNotifySeq || 0;
      let r = await fetch(backendBase() + "/agentY/notifications?since=" + since, { cache: "no-store" });
      if (!r.ok) return;
      let snap = await r.json();
      if (typeof snap.seq === "number" && snap.seq < since) {
        // Host restarted (its counter reset below ours) → re-drain from 0.
        this._lastNotifySeq = 0;
        r = await fetch(backendBase() + "/agentY/notifications?since=0", { cache: "no-store" });
        if (!r.ok) return;
        snap = await r.json();
      }
      for (const evt of (snap.events || [])) this._handleNotify(evt);
      // Keep polling only while the host still has a generation in flight; once
      // it drains to zero, stop until the next turn re-arms us. `pending` is
      // undefined on older hosts → treat as "keep polling" (prior behavior).
      if (snap.pending === 0) this._stopNotifyPoll();
      else this._armNotifyPoll();
    } catch (_) {}
  }

  // Apply one notification (from the idle poll or a live `notify` SSE event).
  // Idempotent per seq: a lower/equal seq was already handled, so skip it.
  _handleNotify(evt) {
    if (!evt || typeof evt.seq !== "number" || evt.seq <= this._lastNotifySeq) return;
    this._noteNotifySeq(evt.seq);
    // An undo asked for from Slack: the host rewound the conversation, and the
    // canvas half is this panel's to do.
    if (evt.kind === "undo" && evt.undo) {
      this._applyUndo(evt.undo);
      return;
    }
    try {
      if (evt.output && evt.output.path) {
        this.injectNode(evt.output);           // drop the finished asset onto the canvas
      }
    } catch (e) { console.error("[agentY] notify injectNode failed", e); }
    const t = evt.toast || {};
    if (t.title || t.body) this._toast(t);
  }

  // A self-contained pop-up: an in-UI toast on <body> (always) plus an OS-level
  // browser Notification when the user has granted permission (valuable when the
  // ComfyUI tab is in the background). Permission is requested on a user gesture
  // in `send()`; we never force a prompt here.
  _toast(t) {
    const level = t.level || "info";
    try {
      let host = document.getElementById("agentY-toast-host");
      if (!host) {
        host = el("div", { id: "agentY-toast-host", className: "ay-toast-host" });
        document.body.appendChild(host);
      }
      const card = el("div", { className: "ay-toast ay-" + level });
      const icon = level === "success" ? "✨" : level === "error" ? "⚠️" : "🔔";
      card.appendChild(el("div", { className: "ay-toast-x", textContent: "✕" }));
      card.appendChild(el("div", { className: "ay-toast-title", textContent: icon + "  " + (t.title || "agentY") }));
      if (t.body) card.appendChild(el("div", { className: "ay-toast-body", textContent: t.body }));
      // http(s) only: the address comes from an MCP server's answer, and a
      // javascript: one would run in this page, which holds the session token.
      if (t.url && /^https?:\/\//i.test(String(t.url))) {
        const link = el("span", { className: "ay-toast-link", textContent: "Open in Magnific ↗" });
        link.addEventListener("click", () => { try { window.open(t.url, "_blank", "noopener"); } catch (_) {} });
        card.appendChild(link);
      }
      host.appendChild(card);
      requestAnimationFrame(() => card.classList.add("ay-in"));
      const dismiss = () => {
        card.classList.remove("ay-in");
        setTimeout(() => { if (card.parentNode) card.parentNode.removeChild(card); }, 220);
      };
      card.querySelector(".ay-toast-x").addEventListener("click", dismiss);
      // Errors linger; successes auto-dismiss after 12 s.
      if (level !== "error") setTimeout(dismiss, 12000);
    } catch (e) { console.error("[agentY] toast failed", e); }

    // OS-level notification (best-effort; needs prior granted permission).
    try {
      if (typeof Notification !== "undefined" && Notification.permission === "granted") {
        new Notification(t.title || "agentY", { body: t.body || "", tag: "agentY-magnific" });
      }
    } catch (_) {}
  }

  // Ask once for browser-notification permission, from a user gesture (send()).
  _ensureNotifyPermission() {
    try {
      if (typeof Notification !== "undefined" && Notification.permission === "default") {
        Notification.requestPermission().catch(() => {});
      }
    } catch (_) {}
  }

  // ── queued messages (typed while a turn is running) ──────────────────────────
  _queueMessage(text, opts = {}) {
    this._queue.push({
      text: text || "",
      attachments: this.attachments.slice(),
      // Already shown in the log (it was sent mid-run and handed back) — don't
      // echo it a second time when the queue dispatches it.
      echoed: !!opts.echoed,
      // A dry run queued behind a running turn is still a dry run when its turn
      // comes; the flag has to survive the wait or it silently generates.
      dryRun: !!opts.dryRun,
    });
    this.input.value = "";
    this._autosize();
    this._hidePop();
    this.attachments = [];
    this._renderAttachments();
    this._renderQueue();
  }
  _renderQueue() {
    // The chips under the composer are the on-screen conversation's queue.
    if (this._ctx() !== this._viewCtx) return;
    this.queueEl.innerHTML = "";
    this._queue.forEach((q, i) => {
      const label = (q.text || "(image only)") + (q.attachments.length ? `  📎${q.attachments.length}` : "");
      const chip = el("div", { className: "ay-qchip", title: "Queued — sends when the current turn finishes" }, [
        el("span", { className: "ay-qtext", textContent: "⏳ " + label }),
      ]);
      // "Send now": hand it to the turn that is already running instead of
      // waiting for it to end. Text only — an interjection reaches the agent as
      // part of a tool result, which carries no images.
      if (this.streaming && this.curRequestId && q.text && !q.attachments.length) {
        const now = el("span", {
          className: "ay-qnow", textContent: "↳",
          title: "Send now — the agent picks this up at its next step\n(Shift+click: cancel what it's doing and read this first)",
        });
        now.addEventListener("click", (e) => this._interject(i, e.shiftKey));
        chip.append(now);
      }
      chip.append(el("span", { className: "ay-qx", textContent: "✕", title: "Remove from queue" }));
      chip.querySelector(".ay-qx").addEventListener("click", () => { this._queue.splice(i, 1); this._renderQueue(); });
      this.queueEl.append(chip);
    });
  }

  // When a message sent into a running turn will be read: at the end of the step
  // the agent is in. Said with the message, because a long step (a 26 GB download,
  // a render) used to make the agent look as if it had not heard.
  static whenRead(step, urgent) {
    if (urgent || !step || !step.name) return "";
    const mins = (s) => (s >= 90 ? Math.round(s / 60) + " min" : Math.round(s) + " s");
    const d = step.download;
    if (d) {
      const of = d.total_gb ? ` — ${d.done_gb} / ${d.total_gb} GB` : ` — ${d.done_gb} GB`;
      const eta = d.eta_min != null ? `, ~${Math.max(1, Math.round(d.eta_min))} min left` : "";
      return `it is downloading ${d.file}${of}${eta}; it reads this at its next check, within a minute`;
    }
    if ((step.seconds || 0) < 20) return "";   // a short step: it is read in a moment anyway
    return `it reads this when its current step (${step.name}, running ${mins(step.seconds || 0)}) ends`;
  }

  // Deliver queued message #i into the RUNNING turn. The agent reads it at its
  // next tool boundary (urgent cancels the pending call so it reads it instead).
  // A 409 means the turn finished in the meantime — leave it queued, where it
  // will be sent as a normal message, which is what would have happened anyway.
  async _interject(i, urgent = false) {
    const item = this._queue[i];
    if (!item || !item.text) return;
    let res = null;
    try {
      res = await fetch(backendBase() + "/agentY/interject", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ request_id: this.curRequestId, text: item.text, urgent: !!urgent }),
      });
    } catch (e) {
      this._sys("❌ Could not send that mid-run: " + e);
      return;
    }
    if (!res.ok) {
      this._sys(res.status === 409
        ? "_The turn just finished — that message stays queued and sends next._"
        : "❌ Mid-run send failed (" + res.status + ").");
      this._renderQueue();
      return;
    }
    let step = null;
    try { step = ((await res.json()) || {}).current_step || null; } catch (_) {}
    const when = AgentChat.whenRead(step, urgent);
    this._queue.splice(i, 1);
    this._renderQueue();
    this._userMsg(item.text + (urgent ? "  \n_(sent mid-run — urgent)_"
      : `  \n_(sent mid-run${when ? " — " + when : ""})_`));
  }

  // Send a message into the RUNNING turn. Images go in as file paths: a message
  // reaches the agent inside a tool result, which carries text, not pictures. If
  // the turn ended in the meantime (409) or the host can't be reached, it goes out
  // as the next message instead — which is what would have happened anyway.
  async _sendIntoTurn(text, attachments, urgent = false) {
    const paths = (attachments || []).map((a) => a && a.path).filter(Boolean);
    const body = text + (paths.length
      ? "\n\nAttached image(s):\n" + paths.map((p) => "- " + p).join("\n") : "");
    this.input.value = "";
    this._autosize();
    this._hidePop();
    this.attachments = [];
    this._renderAttachments();
    let res = null;
    try {
      res = await fetch(backendBase() + "/agentY/interject", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ request_id: this.curRequestId, text: body, urgent: !!urgent }),
      });
    } catch (_) {
      res = null;
    }
    if (res && res.ok) {
      let step = null;
      try { step = ((await res.json()) || {}).current_step || null; } catch (_) {}
      const when = AgentChat.whenRead(step, urgent);
      const notes = [];
      if (paths.length) notes.push(`${paths.length} image(s) attached`);
      notes.push(urgent ? "sent into the running turn — urgent"
        : "sent into the running turn" + (when ? " — " + when : ""));
      this._userMsg(text + `  \n_(${notes.join(", ")})_`);
      return;
    }
    this._queue.push({ text, attachments: attachments || [], echoed: false, dryRun: false });
    this._renderQueue();
    this._sys("_The turn had just finished — that message goes out next._");
  }

  // Dispatch the next queued message once the pipeline is free (called on `done`).
  _maybeDispatchQueued() {
    if (this.streaming || this.activeAsk || !this._hostUp) return;
    // A prompt-loop render that landed while a turn ran is judged first: what the
    // user typed meanwhile is usually about that very render.
    if (this._pendingJudge) {
      const { v, threadId } = this._pendingJudge;
      this._pendingJudge = null;
      if (threadId === this.threadId) { this._judgeRender(v); return; }
    }
    if (!this._queue.length) return;
    const item = this._queue.shift();
    this._renderQueue();
    // re-captures canvas state at dispatch time; leaves the composer alone
    this.send({ item });
  }

  // Rebuild the model dropdown from a { "<vendor>": [[spec,label],…] } map,
  // preserving the current selection where possible.
  _populateModelSelect(groups) {
    const sel = this.modelSel;
    const cur = sel.value;
    sel.innerHTML = "";
    sel.append(el("option", { value: "", textContent: "🔀 Switch model…" }));
    for (const [group, models] of Object.entries(groups || {})) {
      if (!models || !models.length) continue;
      const og = el("optgroup", { label: group });
      for (const [spec, label] of models) og.append(el("option", { value: spec, textContent: label }));
      sel.append(og);
    }
    if (cur) sel.value = cur;
  }

  // Fetch what a model switch may target: the six tiers (the normal choice) plus
  // the individual roles, which write a per-role override. Both lists come from the
  // agent's tier map, so this menu mirrors Settings ▸ Models & providers exactly.
  async _loadSwitchTargets() {
    let data = null;
    try {
      const r = await fetch(backendBase() + "/agentY/switch_targets", { cache: "no-store" });
      if (r.ok) data = await r.json();
    } catch (_) { /* host down — keep the fallback list */ }
    if (!data || !(data.tiers || []).length) return;
    const sel = this.targetSel;
    const cur = sel.value;
    sel.innerHTML = "";
    sel.append(el("option", { value: "all", textContent: "All tiers" }));
    const tg = el("optgroup", { label: "Tier" });
    for (const t of data.tiers) {
      tg.append(el("option", { value: t.value, textContent: t.label }));
    }
    sel.append(tg);
    if ((data.roles || []).length) {
      const rg = el("optgroup", { label: "Single role (overrides its tier)" });
      for (const r of data.roles) {
        rg.append(el("option", { value: r.value, textContent: `${r.label}  ·  ${r.tier}` }));
      }
      sel.append(rg);
    }
    if (cur && sel.querySelector(`option[value="${cur}"]`)) sel.value = cur;
  }

  // Fetch the live vendor/model list from the host; fall back to static presets.
  async _loadModels() {
    try {
      const r = await fetch(backendBase() + "/agentY/models", { cache: "no-store" });
      if (r.ok) {
        const groups = await r.json();
        if (groups && Object.keys(groups).length) { this._populateModelSelect(groups); return; }
      }
    } catch (_) { this._startReconnect(false); }
    // Host unreachable or returned nothing — show the offline presets for now; the
    // reconnect watcher swaps in the live list (incl. Ollama) once the host answers.
    this._populateModelSelect(MODEL_PRESETS);
  }

  async _applyModel() {
    const spec = this.modelSel.value;
    if (!spec) return;
    if (this.streaming) { this.modelSel.value = ""; return; } // don't switch mid-turn
    const target = this.targetSel.value || "all";
    this.modelSel.value = ""; // reset to placeholder
    try {
      const r = await fetch(backendBase() + "/agentY/switch_model", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ target, spec }),
      });
      const j = await r.json();
      (j.messages && j.messages.length ? j.messages : [(j.ok ? "✅ Model switched." : "❌ Switch failed.")])
        .forEach((m) => this._sys(m));
    } catch (e) {
      this._sys("❌ Switch failed: " + e);
    }
    this._savePanel();
  }

  // ── backend calls ───────────────────────────────────────────────────────────
  async _loadCommands() {
    try {
      const r = await fetch(backendBase() + "/agentY/commands", { cache: "no-store" });
      if (r.ok) this.commands = await r.json();
    } catch (_) {}
  }

  async _loadThreads() {
    try {
      const r = await fetch(backendBase() + "/agentY/threads", { cache: "no-store" });
      const list = r.ok ? await r.json() : [];
      this.threadSel.innerHTML = "";
      // A lead's shots sit indented right under it, in the order it started them.
      this._threadMeta = new Map(list.map((t) => [t.id, t]));
      const ids = new Set(list.map((t) => t.id));
      const shotsOf = new Map();
      for (const t of list) {
        if (!t.lead_id || !ids.has(t.lead_id)) continue;
        if (!shotsOf.has(t.lead_id)) shotsOf.set(t.lead_id, []);
        shotsOf.get(t.lead_id).push(t);
      }
      for (const arr of shotsOf.values()) arr.sort((a, b) => (a.created_at || 0) - (b.created_at || 0));
      this._leadIds = new Set(shotsOf.keys());
      const add = (t, isShot) => {
        let title = t.title || "New chat";
        if (isShot) title = "\u00a0\u00a0↳ " + (t.shot && t.shot !== title ? t.shot + " · " + title : title);
        const opt = el("option", { value: t.id, textContent: title });
        opt.dataset.title = title;
        this.threadSel.append(opt);
      };
      for (const t of list) {
        if (t.lead_id && ids.has(t.lead_id)) continue;
        add(t, false);
        for (const sh of shotsOf.get(t.id) || []) add(sh, true);
      }
      // `running` as the host saw it when it listed them; the heartbeat keeps it fresh.
      if (this._lastHealth && list.some((t) => t && t.running !== undefined)) {
        this._lastHealth.running_threads = list.filter((t) => t && t.running).map((t) => t.id);
      }
      this._syncThreadSel();
      this._refreshThreadDots();
      this._refreshShotBar();
    } catch (_) {}
  }

  // ── shots ───────────────────────────────────────────────────────────────────
  // The lead of the conversation on screen: itself when it started shots, its
  // lead when it is a shot, else null.
  _shotLead(id = this.threadId) {
    if (!id) return null;
    const meta = this._threadMeta && this._threadMeta.get(id);
    if (meta && meta.lead_id) return meta.lead_id;
    return this._leadIds && this._leadIds.has(id) ? id : null;
  }

  // The strip under the top bar: the pipeline run this conversation belongs to.
  // One line that is always there while there is a run - how many stages are
  // approved, what is waiting for you, how many branches are working - and,
  // opened with the plan button, every stage grouped the way the run goes: what
  // comes before the branches, each branch, what waits for them. The record is
  // the host's (its run ledger); nothing here is worked out from the chat.
  //
  // It took over from the strip of shot chips. A stage row selects its node on
  // the canvas; a branch's heading opens its conversation. A lead with shots but
  // no pipeline still gets its chips.
  async _refreshShotBar() {
    if (!this.shotBar) return;
    const id = this.threadId;
    const hide = () => {
      this.shotBar.hidden = true; this._plan = null;
      if (this.planBtn) this.planBtn.classList.remove("ay-on");
    };
    if (!id) { hide(); return; }
    let data = null;
    try {
      const r = await fetch(backendBase() + "/agentY/threads/" + encodeURIComponent(id) + "/plan",
        { cache: "no-store" });
      if (r.ok) data = await r.json();
    } catch (_) {}
    if (this.threadId !== id) return;        // the user moved on meanwhile
    this._plan = data;
    const chips = planChips(data, id);
    if (!data || (!hasPlan(data) && !chips.length)) { hide(); return; }
    const lead = data.lead_id;
    const chip = (cid, label, title) => {
      const b = el("button", { className: "ay-shotchip" + (cid === this.threadId ? " ay-on" : ""),
        textContent: label, title });
      b.addEventListener("click", () => this.openThread(cid));
      return b;
    };
    const els = chips.map((c) => chip(c.id, c.label, c.title));
    // Stop them all from here: the lead's own Stop only exists while ITS turn
    // runs, and shots keep working long after it has handed them their briefs.
    if (anyBranchRunning(data)) {
      const stop = el("button", { className: "ay-shotchip ay-shotstop", textContent: "⏹ Stop shots",
        title: "Stop every running shot of this sequence (their conversations stay)" });
      stop.addEventListener("click", async () => {
        stop.disabled = true;
        let names = [];
        try {
          const r = await fetch(backendBase() + "/agentY/threads/" + encodeURIComponent(lead)
            + "/shots/stop", { method: "POST", headers: { "Content-Type": "application/json" }, body: "{}" });
          if (r.ok) names = ((await r.json()) || {}).stopped || [];
        } catch (_) {}
        this._sys(names.length ? "⏹ Stopped shots: " + names.join(", ") + "." : "⏹ No shot was running.");
        setTimeout(() => this._refreshShotBar(), 1500);
      });
      els.push(stop);
    }
    this.planChipsEl.replaceChildren(...els);
    const line = planLine(data);
    this.planLineEl.hidden = !line;
    this.planLineEl.textContent = line ? (this._planOpen ? "▾ " : "▸ ") + "Plan: " + line : "";
    this._renderPlanBody(data);
    this.shotBar.hidden = false;
  }

  // Opened or closed by the plan button and by the line itself; remembered for
  // the session, so it stays as you left it from one conversation to the next.
  _togglePlan() {
    this._planOpen = !this._planOpen;
    if (!hasPlan(this._plan)) {
      // Nothing to open. Say so once instead of a button that does nothing.
      this._planOpen = false;
      this._sys("_No plan in this conversation yet — it shows the plan the agent last "
        + "wrote here, and the stages of a hook pipeline once one has started._", { transient: true });
      return;
    }
    this._refreshShotBar();
  }

  _renderPlanBody(data) {
    const open = !!this._planOpen && hasPlan(data);
    if (this.planBtn) this.planBtn.classList.toggle("ay-on", open);
    this.planBodyEl.hidden = !open;
    if (!open) { this.planBodyEl.replaceChildren(); return; }
    const rows = [];
    // The plan the agent wrote (asked for, or announced before it started) comes
    // first: it is what the user opened this for when there is no run yet.
    const prop = proposalGroup(data);
    if (prop) {
      const close = el("button", { className: "ay-planclose", textContent: "✕",
        title: "Take this plan off the overview (the chat keeps it)" });
      close.addEventListener("click", (e) => { e.stopPropagation(); this._clearProposal(); });
      rows.push(el("div", { className: "ay-plangroup ay-planprophead" },
        [el("span", { textContent: prop.name }), close]));
      for (const st of prop.steps) {
        const row = el("div", { className: "ay-planrow ay-planstep", title: st.title }, [
          el("span", { className: "ay-planmark", textContent: st.mark }),
          el("span", { className: "ay-planname", textContent: st.text }),
        ]);
        rows.push(row);
      }
    }
    for (const g of data.groups || []) {
      // A branch's heading is the way into its conversation.
      const tid = g.kind === "branch" ? g.thread_id : "";
      const head = el(tid ? "button" : "div", {
        className: "ay-plangroup" + (tid && tid === this.threadId ? " ay-on" : ""),
        textContent: groupLabel(g),
        title: tid ? "Open this branch's conversation" : "" });
      if (tid) head.addEventListener("click", () => this.openThread(tid));
      rows.push(head);
      for (const s of g.stages || []) {
        const row = el("button", { className: "ay-planrow", title: stageTitle(s) }, [
          el("span", { className: "ay-planmark", textContent: stageMark(s) }),
          el("span", { className: "ay-planname", textContent: stageLabel(s) }),
          el("span", { className: "ay-plannote", textContent: stageNote(s) }),
        ]);
        row.dataset.state = s.state || "pending";
        if (s.changed) row.dataset.changed = "1";
        row.addEventListener("click", () => this._selectCanvasNode(s.id));
        rows.push(row);
      }
    }
    this.planBodyEl.replaceChildren(...rows);
  }

  // The ✕ on the written plan: the host forgets it; the chat keeps it.
  async _clearProposal() {
    const id = this.threadId;
    if (!id) return;
    try {
      await fetch(backendBase() + "/agentY/threads/" + encodeURIComponent(id) + "/plan/proposal",
        { method: "DELETE" });
    } catch (_) {}
    this._refreshShotBar();
  }

  // Put a stage's node in front of the user: selected and in view.
  _selectCanvasNode(id) {
    try {
      const graph = app.graph;
      const node = graph && graph.getNodeById && (graph.getNodeById(Number(id)) || graph.getNodeById(id));
      const canvas = app.canvas;
      if (!node || !canvas) {
        this._sys("_Node " + id + " is not on the graph that is open now._", { transient: true });
        return;
      }
      if (canvas.selectNode) canvas.selectNode(node, false);
      else if (canvas.select) canvas.select(node);
      if (canvas.centerOnNode) canvas.centerOnNode(node);
      if (canvas.setDirty) canvas.setDirty(true, true);
    } catch (err) {
      console.warn("[agentY] could not select node", id, err);
    }
  }

  // Reflect the current threadId in the dropdown. With no active thread — a fresh
  // "New chat" that hasn't been persisted yet — show a "--" placeholder instead of
  // leaving the previously-selected conversation's name displayed.
  _syncThreadSel() {
    if (!this.threadSel) return;
    const ph = this.threadSel.querySelector('option[value=""]');
    if (this.threadId) {
      if (ph) ph.remove();
      this.threadSel.value = this.threadId;
    } else {
      if (!ph) this.threadSel.prepend(el("option", { value: "", textContent: "--" }));
      this.threadSel.value = "";
    }
  }

  // Snapshot the current thread's live-rendered panel (thinking/step blocks and
  // all) so returning to it later this session restores exactly what was shown.
  _saveCurrentDom() {
    // Nothing to snapshot: each conversation keeps its live log (see _show).
  }

  // Persist the rendered panel (collapsible think/step blocks and all) to the
  // backend so it survives page reloads / new sessions, not just in-session
  // switches. Fire-and-forget.
  _savePanel() {
    if (!this.threadId) return;
    fetch(backendBase() + "/agentY/threads/" + this.threadId + "/panel", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ html: this._logHtml() }),
    }).catch(() => {});
  }

  newThread() {
    // A fresh context: the conversation on screen until now keeps running, if it is.
    const ctx = this._makeCtx(null);
    ctx.loaded = true;
    this._show(ctx);
    this._clearActive(); // no persisted thread until the first message assigns one
    this._syncThreadSel(); // dropdown shows "--" until the first message assigns a thread
    this._sys("New conversation. Ask me to generate or edit an image/video — results drop onto the graph as nodes.");
  }

  async deleteThread() {
    if (!this.threadId) return this.newThread();
    await this._afterDeleted(await this._deleteIds([this.threadId]));
  }

  // One bulk call, same endpoint the Manage page uses. The host refuses a
  // conversation with a turn running; those come back as `skipped` and stay.
  async _deleteIds(ids) {
    try {
      const res = await deleteConversations(ids);
      if ((res.skipped || []).length) this._sys("Not deleted: a turn is running in " +
        res.skipped.length + " of them. Stop it first.");
      return res.deleted_ids || [];
    } catch (_) {
      this._sys("Could not delete: the agentY host did not answer.");
      return [];
    }
  }

  // Conversations are gone on the host: drop their sessions, and if the one on
  // screen was among them move to the newest remaining one (else a fresh one).
  async _afterDeleted(ids) {
    if (!ids || !ids.length) return;
    const wasOpen = ids.includes(this.threadId);
    for (const id of ids) this._ctxs.delete(id);
    await this._loadThreads();
    if (!wasOpen) return;
    const next = Array.from(this.threadSel.options).find((o) => o.value && !ids.includes(o.value));
    if (next) await this.openThread(next.value); else this.newThread();
  }

  async renameThread(title) {
    if (!this.threadId) return this._sys("Nothing to rename yet - send a message first.");
    try {
      const saved = await renameConversation(this.threadId, title);
      this._onRenamed(this.threadId, saved);
    } catch (e) {
      this._sys("Could not rename: " + e.message);
    }
  }

  _onRenamed(id, title) {
    const opt = this.threadSel && this.threadSel.querySelector(`option[value="${id}"]`);
    if (opt) { opt.dataset.title = title; opt.textContent = title; }
    this._loadThreads();
  }

  // ── the conversation menu ──────────────────────────────────────────────────
  _closeConvMenu() {
    if (this._convMenu) this._convMenu.remove();
    this._convMenu = null;
    if (this._convMenuOff) {
      for (const d of this._convMenuDocs || [document]) d.removeEventListener("mousedown", this._convMenuOff, true);
      this._convMenuOff = null;
    }
  }

  _toggleConvMenu() {
    if (this._convMenu) return this._closeConvMenu();
    const menu = el("div", { className: "ay-cmenu" });
    this._convMenu = menu;
    this.convMenuBtn.parentElement.append(menu);
    this._convMenuOff = (e) => {
      // the panel can sit in a shadow root (the viewer), where e.target is the host
      if (!eventInside(e, menu) && !eventInside(e, this.convMenuBtn)) this._closeConvMenu();
    };
    // ...and popped out with the viewer it is in another document, which a
    // listener on this page's document never hears from.
    const own = menu.ownerDocument || document;
    this._convMenuDocs = own === document ? [document] : [document, own];
    for (const d of this._convMenuDocs) d.addEventListener("mousedown", this._convMenuOff, true);
    this._renderConvMenu("main");
  }

  _renderConvMenu(mode) {
    const menu = this._convMenu;
    if (!menu) return;
    menu.replaceChildren();
    const item = (label, fn, cls = "", sub = "") => {
      const it = el("div", { className: "ay-cm-item " + cls }, [el("span", { textContent: label }),
        sub ? el("small", { textContent: sub }) : null].filter(Boolean));
      it.addEventListener("mousedown", (e) => { e.preventDefault(); fn(); });
      return it;
    };
    if (mode === "rename") {
      const cur = this._threadMeta && this._threadMeta.get(this.threadId);
      const inp = el("input", { value: (cur && cur.title) || "", placeholder: "Conversation name" });
      const go = async () => { const v = inp.value.trim(); if (v) { this._closeConvMenu(); await this.renameThread(v); } };
      const ok = el("button", { className: "ay-btn", textContent: "Save" });
      ok.addEventListener("click", go);
      const no = el("button", { className: "ay-btn", textContent: "Cancel" });
      no.addEventListener("click", () => this._renderConvMenu("main"));
      inp.addEventListener("keydown", (e) => {
        if (e.key === "Enter") { e.preventDefault(); go(); }
        if (e.key === "Escape") { e.stopPropagation(); this._renderConvMenu("main"); }
      });
      menu.append(el("div", { className: "ay-cm-row" }, [inp, ok, no]));
      inp.focus(); inp.select();
      return;
    }
    if (mode === "delete") {
      const cur = this._threadMeta && this._threadMeta.get(this.threadId);
      const yes = el("button", { className: "ay-btn", textContent: "Delete" });
      yes.addEventListener("click", async () => { this._closeConvMenu(); await this.deleteThread(); });
      const no = el("button", { className: "ay-btn", textContent: "Cancel" });
      no.addEventListener("click", () => this._renderConvMenu("main"));
      menu.append(el("div", { className: "ay-cm-row" },
        [el("span", { textContent: `Delete "${(cur && cur.title) || "this conversation"}"? This cannot be undone.` }), yes, no]));
      return;
    }
    // main: search box, its results, then the actions
    const search = el("input", { placeholder: "Search conversations…" });
    const results = el("div");
    let hits = [], sel = 0, seq = 0, timer = null;
    const paint = () => {
      results.replaceChildren();
      hits.forEach((t, i) => {
        const it = item(t.title || "New chat", () => { this._closeConvMenu(); this.openThread(t.id); },
          i === sel ? "sel" : "", t.snippet || "");
        results.append(it);
      });
    };
    const run = () => {
      const q = search.value.trim().toLowerCase();
      if (!q) { hits = []; return paint(); }
      // Titles answer at once from the list already loaded; message content
      // comes back from the host a moment later and is merged in.
      const meta = Array.from(this._threadMeta ? this._threadMeta.values() : []);
      hits = meta.filter((t) => (t.title || "").toLowerCase().includes(q)).slice(0, 12);
      sel = 0; paint();
      clearTimeout(timer);
      const mine = ++seq;
      timer = setTimeout(async () => {
        const more = await searchConversations(search.value.trim());
        if (mine !== seq || !this._convMenu) return;
        const have = new Set(hits.map((t) => t.id));
        hits = hits.concat(more.filter((t) => !have.has(t.id))).slice(0, 20);
        paint();
      }, 200);
    };
    search.addEventListener("input", run);
    search.addEventListener("keydown", (e) => {
      if (e.key === "ArrowDown" && hits.length) { e.preventDefault(); sel = (sel + 1) % hits.length; paint(); }
      else if (e.key === "ArrowUp" && hits.length) { e.preventDefault(); sel = (sel - 1 + hits.length) % hits.length; paint(); }
      else if (e.key === "Enter" && hits[sel]) { e.preventDefault(); const id = hits[sel].id; this._closeConvMenu(); this.openThread(id); }
      else if (e.key === "Escape") { e.stopPropagation(); this._closeConvMenu(); }
    });
    menu.append(search, results, el("div", { className: "ay-cm-sep" }),
      item("＋  New conversation", () => { this._closeConvMenu(); this.newThread(); }),
      item("✎  Rename conversation…", () => this._renderConvMenu("rename")),
      item("🗑  Delete conversation…", () => this._renderConvMenu("delete"), "danger"),
      el("div", { className: "ay-cm-sep" }),
      item("⚙  Manage conversations…", () => {
        this._closeConvMenu();
        openConversationManager({
          currentId: this.threadId,
          anchor: this.wrap,
          onOpen: (id) => this.openThread(id),
          onRenamed: (id, t) => this._onRenamed(id, t),
          onDeleted: (ids) => this._afterDeleted(ids),
        });
      }),
      item("🏷  Manage tags…", () => {
        this._closeConvMenu();
        openTagManager({ anchor: this.wrap });
      }));
    search.focus();
  }

  async openThread(id) {
    if (!id || id === this.threadId) return;
    await this._renderThread(id);
    // Whatever was just drawn is a snapshot; only the host knows whether this
    // conversation still has a turn in flight.
    await this._syncRunState();
  }

  // `fresh` rebuilds from the persisted record, ignoring (and dropping) the
  // session DOM cache. Needed after an adopted turn ends: the cached DOM is the
  // mid-turn snapshot, and _saveCurrentDom below would otherwise re-cache it and
  // hand it straight back as if it were the finished conversation.
  async _renderThread(id, fresh = false) {
    let ctx = this._ctxs.get(id);
    // `fresh`: rebuild from what the host holds — but never under a turn that is
    // still writing into this log.
    if (ctx && fresh && !ctx.streaming) {
      ctx.logEl.replaceChildren();
      ctx.loaded = false;
    }
    if (!ctx) ctx = this._makeCtx(id);
    this._show(ctx);
    this._saveActive(id);
    this._syncThreadSel(); // drop the "--" placeholder and select the opened thread
    this._loadPromptLoop(); // this conversation's prompt loop, if it has one
    this._refreshShotBar();
    // Shown already this session: its live log is still there, thinking/step
    // blocks and all, and still being written if a turn of it is running.
    if (ctx.loaded) return;
    ctx.loaded = true;
    try {
      const r = await fetch(backendBase() + "/agentY/threads/" + id, { cache: "no-store" });
      if (!r.ok) return;
      const t = await r.json();
      ctx._builtAt = t.server_time || 0;
      this._as(ctx, () => {
        // Prefer the persisted rendered panel — collapsible think/step blocks
        // intact, survives page reloads — and only fall back to the text-only
        // message log for threads that were never rendered (e.g. pre-dating this).
        if (t.panel_html) {
          this.logEl.innerHTML = t.panel_html;
          // Said since that panel was saved, by a turn nobody had open (a shot,
          // a lead its shots woke, Slack): added below it rather than lost.
          for (const m of t.messages_after_panel || []) {
            if (m.role === "user") this._userMsg(m.content);
            else if (m.role === "assistant") this._assistantMsg(m.content);
            else this._sys(m.content);
          }
          this.logEl.scrollTop = this.logEl.scrollHeight;
          return;
        }
        for (const m of t.messages || []) {
          if (m.role === "user") this._userMsg(m.content);
          else if (m.role === "assistant") this._assistantMsg(m.content);
          else this._sys(m.content);
        }
      });
    } catch (_) { ctx.loaded = false; }
  }

  // ── rendering ────────────────────────────────────────────────────────────────
  // `force` = a new MESSAGE arrived (yours, the agent's, a system line, a question
  // waiting on you). Those always scroll into view, wherever you had scrolled to —
  // that is the thing you asked to see. Everything else — streamed text, step and
  // tool blocks, console lines, the working caret — only follows while you are
  // already at the bottom, so reading back through a running turn is not a fight.
  _scroll(force) {
    // Keep the "working" caret as the last item while a turn runs — every render
    // path funnels through here, so appending content never buries the marker.
    if (this._workingEl && this._workingEl.parentNode === this.logEl &&
        this.logEl.lastElementChild !== this._workingEl) {
      // Keep the "..." last only when new content landed after it (the JS timer
      // owns the dot text, so moving the node here doesn't disturb the animation).
      this.logEl.appendChild(this._workingEl);
    }
    if (force) this._stick = true;
    if (!this._stick) return;
    this.logEl.scrollTop = this.logEl.scrollHeight;
  }

  // Show/hide the animated "agent is working" dots. Driven by _setBusy so it
  // appears the instant the pipeline starts and clears on done / stop / error.
  // The "..." is animated in JS (a setInterval cycling . / .. / ...) rather than
  // CSS, because @keyframes didn't render inside this ComfyUI sidebar panel.
  _setWorking(on) {
    if (on) {
      if (!this._workingEl) {
        this._dotsEl = el("span", { className: "ay-dots", textContent: "." });
        this._workingEl = el("div", { className: "ay-working", title: "agentY is working…" },
          [this._dotsEl]);
      }
      this.logEl.appendChild(this._workingEl); // (re)pin to the end of the log
      if (!this._workingTimer) {
        let n = 1;
        const dots = this._dotsEl;   // this conversation's: the timer outlives the context switch
        dots.textContent = ".";
        this._workingTimer = setInterval(() => {
          n = (n % 3) + 1; // 1 → 2 → 3 → 1 …
          dots.textContent = ".".repeat(n);
        }, 350);
      }
      this._scroll();
    } else {
      if (this._workingTimer) { clearInterval(this._workingTimer); this._workingTimer = null; }
      if (this._workingEl && this._workingEl.parentNode) {
        this._workingEl.parentNode.removeChild(this._workingEl);
      }
    }
  }

  // Panel snapshot with the transient bits removed: the working caret (else it is
  // restored as a stray blinking cursor with no turn running) and host-state
  // notices like "host is back" (else every restart leaves a line in the saved
  // conversation forever). Taken off a clone so the live panel is never touched.
  _logHtml() {
    const clone = this.logEl.cloneNode(true);
    clone.querySelectorAll(".ay-working, .ay-transient").forEach((n) => n.remove());
    return clone.innerHTML;
  }
  _sys(text, opts) {
    const cls = "ay-msg ay-system" + (opts && opts.transient ? " ay-transient" : "");
    this.logEl.append(el("div", { className: cls, innerHTML: mdToHtml(text) }));
    this._scroll(true);
  }
  _userMsg(text) {
    // Whatever the user says next answers the open question: its cards go quiet.
    for (const g of this.logEl.querySelectorAll(".ay-choices:not(.answered)")) {
      g.classList.add("answered");
      for (const c of g.querySelectorAll(".ay-choice")) c.disabled = true;
    }
    const node = el("div", { className: "ay-msg ay-user", innerHTML: mdPlain(text) });
    node.dataset.raw = String(text || "").trim();   // see the "request" event
    this.logEl.append(node);
    this._scroll(true);
  }
  // A card of a choices block was clicked: its option is the user's answer,
  // sent as if typed (a reply that is only its number reads the same to the
  // agent). The cards of that question go quiet; the panel's saved HTML keeps
  // which one was picked.
  _pickChoice(card) {
    const group = card.closest(".ay-choices");
    if (!group || group.classList.contains("answered") || card.disabled) return;
    if (this.streaming) return;   // a turn is running: the question is not open
    const answer = card.dataset.answer || "";
    if (!answer) return;
    group.classList.add("answered");
    card.classList.add("picked");
    for (const b of group.querySelectorAll(".ay-choice")) b.disabled = true;
    this.input.value = answer;
    this.send();
  }
  _assistantMsg(text) {
    this.logEl.append(el("div", { className: "ay-msg ay-assistant", innerHTML: mdToHtml(text) }));
    this._scroll(true);
  }
  _ensureAssistant() {
    if (!this.curAssistant) {
      this.curAssistant = el("div", { className: "ay-msg ay-assistant" });
      this.curAssistant._raw = "";
      this.logEl.append(this.curAssistant);
      this._freshAssistant = true;   // the reply is APPEARING, not just growing
    }
    return this.curAssistant;
  }
  _appendAssistant(text) {
    const m = this._ensureAssistant();
    m._raw += text;
    m.innerHTML = mdToHtml(m._raw);
    const fresh = this._freshAssistant;
    this._freshAssistant = false;
    this._scroll(fresh);
  }
  _stepStart(name) {
    const details = el("details", { className: "ay-step", open: false });
    const body = el("div", { className: "ay-step-body" });
    details.append(el("summary", { textContent: name }), body);
    this.logEl.append(details);
    this.curStep = { details, body, name };
    this._scroll();
  }
  _stepText(text) {
    if (!this.curStep) this._stepStart("working");
    this.curStep.body.textContent += text;
    this._scroll();
  }
  _stepEnd() { this.curStep = null; }
  // Render an agent tool call / result as a card, inline in the chat log (so it
  // persists via _savePanel like every other block). The call opens the card and
  // its result completes it; the edge and the chip carry the calling agent's colour.
  _toolBlock(ev) {
    this.curAssistant = null; // close the current text bubble; keep ordering
    this._toolBlocks = this._toolBlocks || {};
    const id = ev.id || "";
    let blk = ev.phase === "call" ? null : (id && this._toolBlocks[id]);
    if (!blk) {
      blk = this._toolCard(ev);
      this.logEl.append(blk.details);
      if (id) this._toolBlocks[id] = blk;
    }
    if (ev.phase === "call") {
      blk.input.textContent = ev.input || "(no input)";
      blk.inputRow.hidden = false;
    } else {
      const failed = /^error/i.test(String(ev.result || "").trim());
      blk.result.textContent = ev.result || "(done)";
      blk.resultRow.hidden = false;
      blk.state.textContent = failed ? "⚠" : "✓";
      blk.details.classList.add(failed ? "ay-failed" : "ay-done");
    }
    this._scroll();
  }
  _toolCard(ev) {
    const { agent, name } = splitToolName(ev);
    const details = el("details", { className: "ay-step ay-tool", open: false });
    details.style.setProperty("--ay-agent", agentColor(agent));
    const state = el("span", { className: "ay-tstate", textContent: "…" });
    const summary = el("summary", {}, [el("span", { textContent: "🔧" })]);
    if (agent) {
      summary.append(el("span", { className: "ay-agent" }, [el("span", { className: "ay-dot" }), agent]));
    }
    summary.append(el("span", { className: "ay-tname", textContent: name, title: name }));
    // A call another agent answers (analyze_image -> the vision agent) says so.
    const via = viaLabel(ev.via);
    if (via) {
      const chip = el("span", { className: "ay-agent ay-via", title: `answered by the ${via.agent} agent` },
        ["→", el("span", { className: "ay-dot" }), via.text]);
      chip.style.setProperty("--ay-agent", agentColor(via.agent));
      summary.append(chip);
    }
    summary.append(state);
    const row = (key) => {
      const val = el("pre", { className: "ay-kv-val" });
      const kv = el("div", { className: "ay-kv", hidden: true },
        [el("span", { className: "ay-kv-key", textContent: key }), val]);
      return { kv, val };
    };
    const inp = row("input");
    const res = row("result");
    details.append(summary, el("div", { className: "ay-step-body" }, [inp.kv, res.kv]));
    return { details, state, input: inp.val, inputRow: inp.kv, result: res.val, resultRow: res.kv };
  }
  // ── the run ──────────────────────────────────────────────────────────────
  // Everything the executor says while a turn runs — its status lines, ComfyUI's
  // console, the files it saved — in ONE card. While the turn runs the card is
  // docked above the composer, where it can be watched without scrolling; when the
  // turn ends it is filed into the conversation at the point the run began. It used
  // to be a status line that replaced itself, a console block per burst of output
  // and a system line per saved file: twenty lines for a ten-image run.
  _run() {
    if (this._runEl) return this._runEl;
    this.curAssistant = null;   // close the text bubble first; keeps ordering
    const anchor = el("div", { className: "ay-run-anchor" });
    this.logEl.append(anchor);
    const text = el("span", { className: "ay-run-text", textContent: "Working…" });
    const count = el("span", { className: "ay-run-count" });
    const fill = el("div", { className: "ay-bar-fill" });
    const bar = el("div", { className: "ay-bar-track", hidden: true }, [fill]);
    const summary = el("summary", {},
      [el("span", { className: "ay-livedot" }), el("span", { textContent: "⚙️" }), text, count, bar]);
    const steps = el("div", { className: "ay-run-steps" });
    const outs = el("div", { className: "ay-run-outs", hidden: true });
    const conSum = el("summary", { textContent: "🖥 ComfyUI console" });
    const conBody = el("div", { className: "ay-con-body" });
    const con = el("details", { className: "ay-run-console", hidden: true }, [conSum, conBody]);
    const body = el("div", { className: "ay-run-body" }, [steps, outs, con]);
    const details = el("details", { className: "ay-step ay-run ay-live", open: false }, [summary, body]);
    this._ctx().dockEl.append(details);
    this._refreshDock();
    this._runEl = { details, anchor, text, count, bar, fill, steps, outs, con, conSum, conBody, body,
      conLines: 0, outputs: 0, total: 0, finished: 0, failed: false,
      bars: new Map(), queued: new Map(), queueRow: null };
    return this._runEl;
  }
  // One status line; the newest is also the card's title. Two kinds are rewritten
  // in place instead of stacking: a run's progress bar (one row per run, keyed by
  // its "[i/N]" prefix, so parallel runs don't overwrite each other), and ComfyUI
  // queue reports. Every waiting run re-reports its place whenever the queue
  // moves — ten parallel runs made forty-odd "⏳ Queue: n job(s) ahead" lines that
  // said one thing — so those fold into a single row for the whole run.
  _status(text) {
    const line = String(text || "").trim();
    if (!line) return;
    const r = this._run();
    const pm = line.match(/^\[\d+\/\d+\]\s*/);
    const prefix = pm ? pm[0].trim() : "";
    const bare = pm ? line.slice(pm[0].length) : line;
    const queue = bare.match(/^⏳ Queue: (\d+) job/u);
    // "🚀 Queuing iteration i/N…" + "✅ Iteration i/N queued · prompt_id=…", a pair
    // per run: one row that counts up. The latest line, prompt id and all, stays
    // on the row's tooltip.
    const sub = bare.match(/^(🚀 Queuing iteration|✅ Iteration) (\d+)\/(\d+)/u);
    const isBar = /[█░]/.test(line);
    if (sub) {
      const n = Number(sub[3]);
      if (sub[1].startsWith("✅")) r.submitted = Math.max(r.submitted || 0, Number(sub[2]));
      if (!r.submitRow) {
        r.submitRow = el("div", { className: "ay-run-step" });
        r.steps.append(r.submitRow);
      }
      const done = r.submitted || 0;
      r.submitRow.textContent = done >= n ? `✅ ${n}/${n} queued` : `🚀 Queuing ${done}/${n}…`;
      r.submitRow.title = line;
      r.text.textContent = r.submitRow.textContent;
      r.text.title = line;
    } else if (queue) {
      r.queued.set(prefix, Number(queue[1]));
      if (!r.queueRow) {
        r.queueRow = el("div", { className: "ay-run-step" });
        r.steps.append(r.queueRow);
      }
      this._queueText();
    } else {
      // A run that says anything else has left the queue.
      if (r.queued.delete(prefix)) {
        if (r.queued.size) this._queueText();
        else r.queueRow = null;   // the row stays as history; a new wait starts a new one
      }
      // A download's bar line starts with its file name: one row per file, so two
      // downloads at once are two rows counting up, not one row they fight over.
      const dl = bare.match(/^⬇️ (\S+) [█░]/u);
      const barKey = dl ? `${prefix}⬇${dl[1]}` : prefix;
      let row = isBar ? r.bars.get(barKey) : null;
      if (!row) {
        row = el("div", { className: "ay-run-step" });
        r.steps.append(row);
      }
      row.textContent = line;
      if (isBar) r.bars.set(barKey, row);
      else r.bars.delete(prefix);
      if (dl && isBar) {
        this._downloadTotal(dl[1], bare);
      } else {
        r.text.textContent = line.replace(/\[[█░]+\]\s*/, "");
        r.text.title = line;
      }
    }
    if (/^(❌|🛑|⏹)/u.test(bare)) r.failed = true;
    else if (/^✅/u.test(bare)) r.failed = false;
    const it = line.match(/Iteration (\d+)\/(\d+)/) || line.match(/^\[(\d+)\/(\d+)\]/);
    if (it) r.total = Math.max(r.total, Number(it[2]));
    if (/^\[\d+\/\d+\]\s*✅ Done/u.test(line)) r.finished += 1;
    const pct = isBar && line.match(/\((\d+)%\)/);
    if (pct && r.total <= 1) this._runBar(Number(pct[1]));
    this._runCount();
    r.body.scrollTop = r.body.scrollHeight;
  }
  // Several downloads at once: the card's title and bar add them all up (GB done of
  // GB in all, speed, time left) instead of showing whichever file spoke last, so
  // they no longer flick between files. The per-file rows stay below.
  _downloadTotal(file, bare) {
    const r = this._runEl;
    const size = bare.match(/([\d.]+)\/([\d.]+) GB/);
    const rate = bare.match(/([\d.]+) MB\/s/);
    if (!r.dls) r.dls = new Map();
    const prev = r.dls.get(file) || {};
    r.dls.set(file, {
      done: size ? Number(size[1]) : prev.done || 0,
      total: size ? Number(size[2]) : prev.total || 0,
      rate: / done$/.test(bare) ? 0 : rate ? Number(rate[1]) : prev.rate || 0,
    });
    let done = 0, total = 0, mbps = 0, running = 0;
    for (const d of r.dls.values()) {
      done += d.done; total += d.total; mbps += d.rate;
      if (d.done < d.total) running += 1;
    }
    const n = r.dls.size;
    const pct = total > 0 ? Math.min(100, (100 * done) / total) : 0;
    const info = [`${done.toFixed(1)}/${total.toFixed(1)} GB`];
    if (mbps > 0) {
      info.push(`${mbps.toFixed(1)} MB/s`);
      const left = ((total - done) * 1024) / mbps;
      if (left > 0) info.push(left >= 90 ? `${Math.round(left / 60)} min left` : `${Math.round(left)} s left`);
    } else if (!running) {
      info.push("done");
    }
    const what = n === 1 ? `⬇️ ${file}` : `⬇️ ${n} downloads${running && running < n ? ` (${running} running)` : ""}`;
    const text = `${what} · ${Math.round(pct)}% · ${info.join(" · ")}`;
    r.text.textContent = text;
    r.text.title = [...r.dls.keys()].join("\n");
    this._runBar(pct);
  }
  // The run's one queue row: how far back the furthest waiting run is, and how
  // many are waiting.
  _queueText() {
    const r = this._runEl;
    const ahead = Math.max(...r.queued.values());
    const waiting = r.queued.size;
    const text = `⏳ Queue: ${ahead} job${ahead === 1 ? "" : "s"} ahead`
      + (waiting > 1 ? ` · ${waiting} runs waiting` : "");
    r.queueRow.textContent = text;
    r.text.textContent = text;
    r.text.title = text;
  }
  _runBar(pct) {
    const r = this._runEl;
    r.bar.hidden = false;
    r.fill.style.width = Math.max(0, Math.min(100, pct)) + "%";
  }
  _runCount() {
    const r = this._runEl;
    if (r.total > 1) {
      const done = Math.min(Math.max(r.finished, r.outputs), r.total);
      r.count.textContent = `${done}/${r.total}`;
      this._runBar(Math.round((100 * done) / r.total));
    } else {
      r.count.textContent = r.outputs ? `${r.outputs} output${r.outputs === 1 ? "" : "s"}` : "";
    }
  }
  // ComfyUI's own terminal, relayed while the queue runs: a log to scroll back
  // through, nested in the run and closed, because a model load can run to
  // dozens of lines.
  _consoleLine(text) {
    const r = this._run();
    r.con.hidden = false;
    r.conBody.textContent += (r.conLines ? "\n" : "") + text;
    r.conLines += 1;
    r.conSum.textContent = `🖥 ComfyUI console · ${r.conLines} line${r.conLines === 1 ? "" : "s"}`;
    if (r.con.open) r.conBody.scrollTop = r.conBody.scrollHeight;
  }
  // A file the run produced, named in the run rather than as a line of its own.
  _runOutput(ev, placed) {
    const r = this._run();
    const path = String(ev.path || ev.filename || "");
    r.outputs += 1;
    r.outs.hidden = false;
    r.outs.append(el("div", { className: "ay-run-out", title: path }, [
      el("span", { textContent: isAudioOutput(ev) ? "🔊" : ev.kind === "video" ? "🎬" : "🖼" }),
      el("span", { className: "ay-run-out-name", textContent: path.split(/[\\/]/).pop() || path }),
      el("span", {
        className: "ay-run-out-note",
        textContent: placed ? "on the canvas" : "saved",
        title: placed ? "" : "Not placed on the canvas — Settings ▸ Canvas",
      }),
    ]));
    this._runCount();
  }
  // File the run into the conversation where it began. Called wherever the old
  // status line was cleared: the turn ending, a stop, a stream that went quiet.
  // "12.4k in · 1.2k out · 68% cached · 9 calls · ⏱ 3:07", for the conversation
  // on screen. Hidden until its turn has started. The clock runs from the turn's
  // start (ctx.turnStart) and stops where it ended (ctx.turnEnd); while a turn
  // on screen runs, one timer redraws the line each second.
  _renderUsage() {
    const box = this.usageEl;
    if (!box) return;
    const ctx = this._viewCtx;
    const u = ctx && ctx.usage;
    const start = ctx && ctx.turnStart;
    if (start && !ctx.turnEnd && !ctx.streaming) ctx.turnEnd = Date.now();   // a stream that went quiet
    const seconds = start ? ((ctx.turnEnd || Date.now()) - start) / 1000 : null;
    const running = !!(start && !ctx.turnEnd);
    if (running && !this._clockTimer) {
      this._clockTimer = setInterval(() => this._renderUsage(), 1000);
    } else if (!running && this._clockTimer) {
      clearInterval(this._clockTimer);
      this._clockTimer = null;
    }
    if (!u && seconds === null) { box.hidden = true; box.textContent = ""; return; }
    box.textContent = formatUsage(u, seconds);
    box.hidden = false;
  }

  _clearStatus() {
    const r = this._runEl;
    this._runEl = null;
    if (!r) return;
    r.details.classList.remove("ay-live");
    r.details.classList.add(r.failed ? "ay-failed" : "ay-done");
    if (!r.failed && !r.bar.hidden) r.fill.style.width = "100%";
    // Filed, the card says how the run ended; its last line is one click away.
    const outs = r.outputs ? ` · ${r.outputs} output${r.outputs === 1 ? "" : "s"}` : "";
    r.text.textContent = (r.failed ? "Stopped" : "Finished") + outs;
    // Filed at the END of what the turn did, because finished/stopped is where the
    // run ends: after the tool call that started it and anything else since, but
    // ahead of the agent's closing words. The anchor (dropped when the first
    // status line arrived, often mid-intro) only bounds how far up it may go —
    // placing the card AT the anchor put it above the call that launched the run.
    if (r.anchor.isConnected) {
      let after = r.anchor.parentNode.lastElementChild;
      while (after && after !== r.anchor
             && (after.classList.contains("ay-assistant") || after.classList.contains("ay-working"))) {
        after = after.previousElementSibling;
      }
      (after || r.anchor).after(r.details);
      r.anchor.remove();
    } else {
      r.details.remove();
    }
    this._refreshDock();
  }

  // The visible graph rect ([x, y, w, h] in graph coordinates), or null when the
  // canvas hasn't laid out yet.
  _visibleArea() {
    try {
      const c = app.canvas;
      const va = (c && (c.visible_area || (c.ds && c.ds.visible_area))) || null;
      if (va && va.length >= 4 && va[2] > 40 && va[3] > 40) return [va[0], va[1], va[2], va[3]];
    } catch (_) {}
    return null;
  }

  // Fallback for a graph with nothing to measure: just inside the top-left of
  // what the user is looking at. A fixed graph coordinate would be "somewhere
  // else" for anyone who has panned away from the origin.
  _viewCorner() {
    const v = this._visibleArea();
    return v ? [v[0] + 80, v[1] + 80] : [80, 80];
  }

  // Where to drop a node the agent just made — a generated media loader, an
  // agentY text node, anything. One rule for all of them: put it next to the
  // nodes that are already on the graph, never out in empty space the user has to
  // go hunting for. When part of the graph is on screen we measure only what is
  // visible, so the drop lands beside the bit of the workflow being looked at
  // rather than at the far edge of a large graph.
  //   near    — a node the new one belongs beside (the hook whose answer it is),
  //             measured instead of the visible block when it's still on canvas.
  //   exclude — the node being placed. It is added to the graph before it is
  //             positioned, and counting it (sitting at LiteGraph's default spot,
  //             near the origin) would drag every drop back to the origin with it.
  // The graph this turn's output belongs to: the one it was started from.
  //
  // Falls back to whatever is active when there is no pinned graph (a node placed
  // outside a turn) or when the pinned one has gone (its tab was closed). Never
  // throws and never refuses to place — a node that lands in a slightly wrong
  // place is recoverable; one that vanishes because the placement bailed is not.
  _targetGraph() {
    const g = this._turnGraph;
    if (g && typeof g.add === "function" && Array.isArray(g._nodes)) return g;
    return app.graph;
  }

  // Say it once per turn, and only when it is actually true: nodes went somewhere
  // the user is not currently looking, which is otherwise indistinguishable from
  // nothing having happened.
  _noteOffscreenDrop() {
    const g = this._targetGraph();
    if (!g || g === app.graph || this._saidOffscreen) return;
    this._saidOffscreen = true;
    // Deliberately not "placed": this also covers edits and deletions, and a
    // delete you cannot see is the one most worth being told about.
    this._sys("📍 Applied to the workflow this run started from — switch back to "
      + "that tab to see it. (The agent opened another workflow on the canvas "
      + "meanwhile; this run's changes still belong to yours.)");
  }

  _dropPos(near = null, exclude = null) {
    const placed = (n) => n && n !== exclude && isXY(n.pos) && isXY(n.size);
    let nodes = [], boxes = [];
    // Measured on the graph the node is going to LAND on, not the active one —
    // otherwise a drop is laid out to miss the nodes of a workflow it will never
    // be part of, and lands on top of the ones it will.
    try {
      const g = this._targetGraph();
      nodes = ((g && g._nodes) || []).filter(placed);
      // Groups are kept off too: a drop inside someone's group box reads as
      // part of it. Shaped like nodes for _freeSpot.
      boxes = this._groupsOf(g).map((gr) => this._groupRect(gr))
        .filter((r) => r.every(Number.isFinite)).map((r) => ({ pos: [r[0], r[1]], size: [r[2], r[3]] }));
    } catch (_) {}
    if (!nodes.length) return this._viewCorner();   // nothing to measure: land in view

    // Measure against the user's own nodes: our earlier drops are what this one is
    // supposed to line up with, not what it should stand clear of. (They are still
    // in `nodes`, so the slot search below keeps off them.)
    const theirs = nodes.filter((n) => !isAgentDrop(n));
    const pool = theirs.length ? theirs : nodes;

    let ref = null;
    if (placed(near)) ref = [near];
    if (!ref) {
      const v = this._visibleArea();
      if (v) {
        const seen = pool.filter(
          (n) => n.pos[0] < v[0] + v[2] && n.pos[0] + n.size[0] > v[0] &&
                 n.pos[1] < v[1] + v[3] && n.pos[1] + n.size[1] > v[1]);
        if (seen.length) ref = seen;
      }
    }
    if (!ref) ref = pool;   // looking at empty space — go where the graph is

    // Just past the right edge of that block, lined up with its top. Drops are
    // allowed to run down as far as the block is tall before starting a new
    // column, so the pile beside a workflow ends up about the shape of it.
    let maxX = -Infinity, minY = Infinity, maxY = -Infinity;
    for (const n of ref) {
      maxX = Math.max(maxX, n.pos[0] + n.size[0]);
      minY = Math.min(minY, n.pos[1]);
      maxY = Math.max(maxY, n.pos[1] + n.size[1]);
    }
    // The node's own size once it has one (a python node, a text box), so the
    // slot really holds it; DROP_SIZE is only the floor.
    const size = exclude && isXY(exclude.size)
      ? [Math.max(DROP_SIZE[0], exclude.size[0]), Math.max(DROP_SIZE[1], exclude.size[1])] : DROP_SIZE;
    return this._freeSpot([maxX + DROP_GAP, minY], nodes.concat(boxes), size,
                          Math.max(maxY - minY, DROP_COL_H));
  }

  // Slide down from `pos` until the slot is clear of everything already on the
  // graph — landing on top of a node is as bad as landing a screen away. Once the
  // column has run `colH` deep, step across into a new one instead of carrying on
  // down, so a run with many outputs fills a block beside the workflow rather than
  // a stripe running off one edge of it. The step across clears the widest node met
  // on the way down, because a media loader grows well past DROP_SIZE once its
  // preview loads. Bounded: a slot a few nodes over beats a frozen panel.
  _freeSpot(pos, nodes, size = DROP_SIZE, colH = DROP_COL_H) {
    let [x, y] = pos;
    const top = y;
    let right = x + size[0];   // widest thing met in the column being filled
    for (let i = 0; i < 60; i++) {
      const hit = nodes.find(
        (n) => x < n.pos[0] + n.size[0] + DROP_GAP && x + size[0] + DROP_GAP > n.pos[0] &&
               y < n.pos[1] + n.size[1] + DROP_GAP && y + size[1] + DROP_GAP > n.pos[1]);
      if (!hit) break;
      right = Math.max(right, hit.pos[0] + hit.size[0]);
      y = hit.pos[1] + hit.size[1] + DROP_GAP;
      if (y > top + colH) { y = top; x = right + DROP_GAP; right = x + size[0]; }
    }
    return [x, y];
  }

  // ── graph node injection (the whole point) ───────────────────────────────────
  // A finished image, video or sound, shown in the chat with its number in the
  // conversation - the number the agent knows it by, so "upscale 3" is the
  // picture with #3 on it. The host decides whether to (Settings > Canvas >
  // "Show results in the chat"); only an explicit false switches it off.
  //
  // A sound comes as kind "audio" when a loader was chosen for it (Settings >
  // Load & save nodes) and as a plain "file" otherwise, so it is told by its
  // name: either way it gets a player.
  _showOutput(ev) {
    if (!ev || ev.show === false) return;
    const audio = isAudioOutput(ev);
    if (ev.kind !== "image" && ev.kind !== "video" && !audio) return;
    if (!ev.filename) return;                 // not staged: nothing this page can load
    // A turn re-read from its start (the panel re-attaching to a running turn)
    // sends its outputs again: the picture is already in this log. A picture the
    // agent asked to be shown AGAIN (show_in_panel) is meant to appear a second
    // time, further down - so those are told apart by their own id instead.
    for (const have of this.logEl.querySelectorAll(".ay-out")) {
      if (ev.again ? have.dataset.again === String(ev.again)
                   : (!have.dataset.again && have.dataset.file === ev.filename)) return;
    }
    // "agentY/<file>": /view takes the folder apart from the name.
    const cut = ev.filename.lastIndexOf("/");
    const src = comfyBase() + "/view?type=input&filename=" + encodeURIComponent(ev.filename.slice(cut + 1))
      + (cut > 0 ? "&subfolder=" + encodeURIComponent(ev.filename.slice(0, cut)) : "");
    const media = audio
      ? soundPlayer(src)
      : ev.kind === "video"
      ? el("video", { className: "ay-out-media", src, controls: true, muted: true, loop: true,
                      preload: "metadata" })
      : el("img", { className: "ay-out-media", src, loading: "lazy", alt: ev.name || "" });
    if (ev.kind === "image") {
      media.title = "Open full size";   // the log's click listener opens it (_makeCtx)
    }
    const label = [ev.index ? "#" + ev.index : "", ev.role || ev.caption || "", ev.name || ""]
      .filter(Boolean).join(" · ");
    const card = el("div", { className: "ay-msg ay-out" + (audio ? " ay-out-sound" : "") },
      [media, el("div", { className: "ay-out-label", textContent: label })]);
    if (ev.index) card.dataset.index = String(ev.index);
    card.dataset.file = ev.filename;
    if (ev.again) card.dataset.again = String(ev.again);
    this.logEl.append(card);
    this._scroll(true);
  }

  injectNode(ev) {
    this._showOutput(ev);
    // Shown again, not made again: the card is all of it. No node, and no line
    // saying a file was saved.
    if (ev && ev.again) return;
    // Dropping results onto the canvas can be switched off (Settings ▸ Canvas ▸
    // "Put results on the canvas"). The HOST decides — one answer covers a turn's
    // own stream, a background Magnific completion and a Slack-driven run alike,
    // where a browser-side toggle would have to be repeated in each and would
    // disagree with itself the moment one was missed.
    //
    // Only an explicit false counts. A host older than this setting sends no
    // `drop` field at all, and the old behaviour is the on one.
    if (ev && ev.drop === false) {
      // Still say where it is. The panel does not render media inline, so with no
      // node and no line the result would exist only as a file nobody was told
      // about. During a turn that is a row in the run; outside one, a line.
      if (this.streaming) { this._runOutput(ev, false); return; }
      const what = { video: "Video", audio: "Audio", model: "3D model" }[ev.kind] || "Image";
      this._sys(`🖼 ${what} saved → \`${ev.path}\`` +
                "  \n_(not placed on the canvas — Settings ▸ Canvas)_");
      return;
    }
    const LG = window.LiteGraph;
    // First one this ComfyUI actually has. The server sends the list (see
    // _NODE_CANDIDATES in agentY_server.py) and puts the Video Helper Suite
    // "(Path)" loaders in front, because those read the file where it already is
    // instead of naming a copy in the input directory.
    const cands = ev.node_candidates
      || (ev.kind === "video" ? ["VHS_LoadVideoPath", "VHS_LoadVideo", "LoadVideo"]
                              : ["VHS_LoadImagePath", "LoadImage"]);
    const type = cands.find((t) => LG && LG.registered_node_types && LG.registered_node_types[t]);
    if (!type) {
      this._sys(`⚠️ ${ev.kind} saved at \`${ev.path}\` — no loader node available in this ComfyUI. Load it manually.`);
      return;
    }
    let node;
    try {
      node = LG.createNode(type);
      this._targetGraph().add(node);
      this._noteOffscreenDrop();
    } catch (e) {
      this._sys(`⚠️ Could not add ${type} node: ${e}`);
      return;
    }
    // Drop it beside the user's nodes rather than at the far graph origin, and
    // clear of them — a run's worth of drops stacks into a block next to the
    // workflow instead of each one starting where the last ended.
    markAgentDrop(node);
    // Results get a place of their own: one group, "agent outputs", in a grid
    // that grows. Failing that (a graph that will not take a group), beside the
    // user's nodes as before.
    let grouped = false;
    try { grouped = this._placeOutput(node); } catch (err) {
      console.warn("[agentY] could not place the result in the outputs group:", err);
    }
    if (!grouped) node.pos = this._dropPos(null, node);
    if (this.streaming) this._runOutput(ev, true);
    // The built-in loaders first; a loader chosen in Settings may keep its file
    // under another name (bEpic's image loader: image_path).
    const wnames = (ev.kind === "image" ? ["image"] : ["video", "file", "path"])
      .concat(["image_path", "video_path", "audio", "audio_path", "model_file",
               "file_path", "filepath", "filename"]);
    const w = wnames.map((n) => (node.widgets || []).find((x) => x.name === n)).find(Boolean);
    if (w) {
      // Two shapes of loader, two different things to write into them. A combo
      // widget is a list of what sits in ComfyUI's input directory, so it takes
      // the staged filename; a free-text widget — VHS's "(Path)" loaders — takes
      // the absolute path and reads the original where it was written. Handing
      // either one the other's value leaves a node pointing at nothing, and the
      // node looks perfectly normal until it runs.
      const isCombo = !!(w.options && Array.isArray(w.options.values));
      const val = (isCombo ? ev.filename : ev.path) || ev.filename || ev.path;
      const offMenu = isCombo && ev.filename && this._offMenu(w, ev.filename);
      if (offMenu) w.options.values.push(ev.filename);
      w.value = val;
      try { if (w.callback) w.callback(val); } catch (_) {}
      if (offMenu) this._freshenMenus([node]);
    }
    // The node keeps the title LiteGraph gave it.
    //
    // It used to be renamed to "agentY · <role>", and a role is a sentence from
    // the hook's own directive — so a drop retitled the node to a paragraph and
    // litegraph widened it to fit, shoving the rest of the graph sideways. A
    // title is not a place to put a sentence.
    //
    // Nothing is lost by leaving it alone. What the file is FOR reaches the next
    // run through the `.agenty.json` written beside every output agentY makes
    // (canvas_hooks._recorded_role reads it), which also survives a reload, a
    // different thread, and the node being retitled by hand — none of which a
    // title does.
    const role = String(ev.role || "").trim();
    if (role && ev.role_declared) this._attachRefNote(node, role);
    this._targetGraph().setDirtyCanvas(true, true);
    this._sys(`🧩 Added **${type}** node → \`${ev.name}\`` + (role ? ` — _${role}_` : ""));
  }

  // The user named this output themselves, in the hook's own prompt. Put their
  // words on the canvas as an `agentY add tag` hanging off the new node, so
  // whatever they wire it into next is told what to take from it. Only ever on a
  // stated role — adding a node per output to someone's graph uninvited is not a
  // courtesy, it's clutter. The tag field is left EMPTY: a name is what the `#`
  // menu offers everywhere, and one invented from a sentence is a name nobody
  // chose and nobody would type.
  _attachRefNote(src, role) {
    const LG = window.LiteGraph;
    if (!LG || !LG.registered_node_types || !LG.registered_node_types["AgentYRefNote"]) return;
    try {
      const note = LG.createNode("AgentYRefNote");
      this._targetGraph().add(note);
      this._noteOffscreenDrop();
      markAgentDrop(note);
      const w = (note.widgets || []).find((x) => x && x.name === "role");
      if (w) {
        w.value = role;
        try { if (w.callback) w.callback(role); } catch (_) {}
      }
      // Fixed, like every other agentY node ("agentY hook", "agentY text"). The
      // role is already IN the node, in the widget right below this line — and
      // pasting it into the title as well only made the node wide enough to
      // cover whatever it was hanging off.
      note.title = "agentY tag";
      note.pos = [src.pos[0] + (src.size ? src.size[0] : 210) + DROP_GAP, src.pos[1]];
      src.connect(0, note, 0);
    } catch (e) {
      // A decoration must never cost the user the node it was decorating.
    }
  }

  // ── SSE event dispatch ───────────────────────────────────────────────────────
  // A stream belongs to the conversation it was started in, but the panel only
  // ever has one DOM. Switching conversations mid-turn used to swap that DOM out
  // from under the live node references, so the rest of the answer was appended
  // to detached nodes and vanished — the turn finished fine server-side while the
  // panel kept showing the snapshot taken at the moment of the switch, with no
  // Stop button (streaming had cleared). While detached we therefore render
  // nothing and let the backend's own message log be the record.
  _isRendering() {
    // Always: a conversation off-screen renders into its own log (see _show), so
    // nothing has to be dropped and nothing is missing when it is opened again.
    return true;
  }

  // Events that must be handled no matter which conversation is on screen: run
  // bookkeeping, and anything whose effect lands on the ComfyUI canvas rather
  // than in this panel — a generated node still belongs on the graph even if the
  // user has looked away. Everything else only paints the chat log, so it is
  // dropped while its conversation is off-screen.
  static ALWAYS_HANDLE = ["thread", "request", "done", "output", "canvas_patch", "notify",
    "checkpoint", "undo"];

  _onEvent(ev) {
    const rendering = this._isRendering();
    if (!rendering && !AgentChat.ALWAYS_HANDLE.includes(ev.type)) {
      if (ev.type === "ask") this.activeAsk = ev.request_id;  // still needs answering
      return;
    }
    switch (ev.type) {
      case "thread":
        if (ev.id) this._bindCtx(this._ctx(), ev.id);  // server-assigned on a first message
        break;
      case "usage":
        // The turn's running total. Kept on its conversation, shown when that
        // conversation is the one on screen.
        this._ctx().usage = ev;
        this._renderUsage();
        break;
      case "request": {
        const ctx = this._ctx();
        ctx.usage = null;              // a new turn counts from zero
        // Its clock from when it began: a turn followed after a reload says when.
        const began = Number(ev.started) * 1000;
        ctx.turnStart = began > 0 && began <= Date.now() ? began : Date.now();
        ctx.turnEnd = null;
        this._renderUsage();
        this.curRequestId = ev.request_id;
        this._seenRuns.add(ev.request_id);
        // Following a turn someone else started (a lead woken by its shots, a
        // shot given more work): show what started it, unless it is already the
        // last thing said here (the log was built after the turn began).
        if (ev.watching && ev.text) {
          const said = [...this.logEl.querySelectorAll(".ay-user")].pop();
          if (!said || said.dataset.raw !== String(ev.text).trim()) this._userMsg(ev.text);
        }
        break;
      }
      case "text":
        this._appendAssistant(ev.data);
        break;
      case "think":
        // fold reasoning into a collapsible thinking step, inline in the chat
        this.curAssistant = null;
        if (!this._thinkStep || !this._thinkStep.details.isConnected) {
          this._stepStart("💭 thinking");
          this._thinkStep = this.curStep;
          this.curStep = null;
        }
        this._thinkStep.body.textContent += ev.data;
        this._scroll();
        break;
      case "tool":
        // render the agent's tool call / result as an inline collapsible block
        this._toolBlock(ev);
        break;
      case "step_start":
        this.curAssistant = null;
        this._stepStart(ev.name || "step");
        break;
      case "step_text":
        this._stepText(ev.data);
        break;
      case "step_end":
        this._thinkStep = null;
        this._stepEnd();
        break;
      case "progress":
      case "qa":
        this._status(ev.data);
        break;
      case "console":
        this._consoleLine(ev.data);
        break;
      case "exec":
        // The run card stays up between workflows; the turn's end files it.
        if (ev.state === "start") this._status("⚙️ ComfyUI running…");
        break;
      case "plan":
        this._sys("🗂️ **Plan:**\n" + (ev.steps || []).map((s, i) => `${i + 1}. ${s}`).join("\n"));
        break;
      case "plan_step":
        break; // (kept lightweight)
      case "checkpoint":
        this._noteCheckpoint(ev);
        break;
      case "undo":
        this._applyUndo(ev);
        break;
      case "output":
        this.curAssistant = null;
        this.injectNode(ev);
        break;
      case "interject_undelivered":
        // Sent mid-run, but the agent had already made its last tool call. It is
        // back in the queue and goes out with the next turn; it's already in the
        // log, so the dispatch won't echo it again.
        for (const t of ev.texts || []) {
          this._queue.push({ text: t, attachments: [], echoed: true });
        }
        this._renderQueue();
        this._sys("_The agent had already finished its last step, so that message "
          + "goes out with the next turn._");
        break;
      case "canvas_patch":
        this.curAssistant = null;
        // Only the ops that actually put something on a graph say where it went;
        // a review being released places nothing and must not claim otherwise,
        // and neither does a text answer whose node placement is switched off.
        if (ev.op !== "review_released" && ev.op !== "review_text"
            && ev.op !== "prompt_version" && ev.op !== "flow_state"
            && !(ev.op === "place_text" && ev.place === false)) this._noteOffscreenDrop();
        let applied = null, patchErr = null;
        try {
        if (ev.op === "place_text") this._placeCanvasText(ev);
        // A prompt version is a strip entry, not a node placement: the widget write
        // travels as its own ordinary patch beside it.
        else if (ev.op === "prompt_version") this._notePromptVersion(ev);
        else if (ev.op === "review_collector") this._reviewCollector(ev);
        else if (ev.op === "review_text") this._reviewText(ev);
        else if (ev.op === "review_released") this._reviewReleased(ev);
        else if (ev.op === "delete_nodes") this._deleteNodes(ev);
        else if (ev.op === "set_mode") this._setNodeMode(ev);
        else if (ev.op === "flow_state") this._flowState(ev);
        else if (ev.op === "edit_graph") applied = this._editGraph(ev);
        else if (ev.op === "layout") applied = this._layoutCanvas(ev);
        else if (ev.op === "place_python") this._placePythonNode(ev);
        else applied = this._applyCanvasPatch(ev);
        } catch (e) { patchErr = e; console.error("[agentY] canvas patch failed:", e); }
        // The host waits for this before it tells the agent the edit is on a canvas.
        if (ev.patch_id) this._ackPatch(ev, applied, patchErr);
        break;
      case "system":
        this.curAssistant = null;
        this._sys(ev.data);
        break;
      case "status_line":
        // A CLI-side notice (memory init, model pull, …) surfaced live during a
        // turn. Render it and advance the seq so the on-done drain won't repeat it.
        // The host sends it to every running turn: the first stream shows it.
        if (typeof ev.seq === "number" && ev.seq <= this._lastStatusSeq) break;
        this.curAssistant = null;
        this._sys(ev.data);
        this._noteStatusSeq(ev.seq);
        break;
      case "notify":
        // A structured background notification (e.g. a Magnific creation that
        // finished mid-turn). Drop it onto the canvas + pop a toast; advancing the
        // seq means the idle poll won't re-handle it.
        this._handleNotify(ev);
        break;
      case "ask":
        this.curAssistant = null;
        this.activeAsk = ev.request_id;
        this._setBusy(true); // awaiting a reply → button reverts to Send
        this.logEl.append(el("div", { className: "ay-msg ay-ask", innerHTML: mdToHtml("⏸️ " + ev.prompt) }));
        this._scroll(true);
        if (this._ctx() === this._viewCtx) this.input.focus();
        break;
      case "error":
        this.curAssistant = null;
        this._sys("❌ " + ev.message);
        break;
      case "done":
        // Stages marked for folding are folded now, once nothing in this turn
        // still addresses their nodes one by one.
        this._foldPending();
        this._refreshShotBar();     // what this turn did to the plan
        // Unpin: outside a turn, "the graph in front of you" is the right answer
        // again, and holding a reference to a closed workflow keeps it alive.
        this._reportCheckpointCanvas();
        this._turnGraph = null;
        this._clearStatus();
        this.curStep = null;
        this.curAssistant = null;
        this._thinkStep = null;
        this._toolBlocks = {};
        this._consoleEl = null;
        this._clearStatus();
        this.streaming = false;
        this._adoptedRun = false;
        this._ctx().turnEnd = this._ctx().turnEnd || Date.now();   // the clock stops here
        this._renderUsage();
        // A question cannot outlive the turn that asked it. The host pops its
        // reply registry in the same breath as this event, so from here on
        // POST /agentY/reply for that id answers 404 — and send() routes every
        // message to /agentY/reply for as long as activeAsk is set. Left
        // standing, the panel echoed each new message into the log, dropped it,
        // and never spoke again: "the CLI says the orchestrator finished and the
        // panel is unresponsive", over a server-side trace that looks perfect
        // because it is. Nothing recovered it, either — the button reads Send
        // (not Stop) while an ask is pending, so _stop(), which does clear it,
        // was unreachable, and _maybeDispatchQueued bails on activeAsk so the
        // queue never drained. The question ends with its turn.
        this.activeAsk = null;
        this._setBusy(false);
        if (rendering) {
          this._savePanel();  // persist the rendered panel so blocks survive reloads
        } else {
          // The turn finished while its conversation was off-screen, so the only
          // rendered panel we have for it is the mid-turn snapshot. Drop that
          // (here and on the backend) so reopening rebuilds from the persisted
          // messages — the complete answer, minus the collapsible blocks — rather
          // than restoring a frozen "thinking…" that looks like a hang.
          this._forgetStalePanel(this.streamThreadId);
        }
        this.streamThreadId = null;
        this._loadThreads();
        this._drainStatus();       // catch any between-/in-turn CLI notices not delivered live
        this._startNotifyPoll();   // (re-)arm the auto-drop poll: this turn may have queued
                                   // an async generation whose completion lands minutes later
        this._maybeDispatchQueued(); // send the next message queued while this turn ran
        break;
    }
    // Persist the in-progress panel periodically (throttled) so a reload or a host
    // restart mid-turn restores what was shown, rather than the pre-turn snapshot.
    if (ev.type !== "done") this._savePanelThrottled();
  }

  _savePanelThrottled() {
    // Only ever persist the panel of the conversation actually on screen — while
    // a stream runs off-screen this would otherwise keep writing the *displayed*
    // thread's DOM, and never the running one's.
    if (this._saveTimer || !this.threadId || !this._isRendering()) return;
    const ctx = this._ctx();   // the timer fires outside this event: save THIS conversation's log
    this._saveTimer = setTimeout(() => {
      ctx._saveTimer = null;
      this._as(ctx, () => this._savePanel());
    }, 1500);
  }

  // Has a stream we own delivered nothing for longer than the host's keep-alive
  // cadence allows? See STREAM_SILENCE_MS. False whenever no stream of ours is
  // running, so callers can ask without checking that first.
  _streamGoneQuiet() {
    if (!this.streaming || this._adoptedRun) return false;
    return Date.now() - (this._lastStreamAt || 0) > STREAM_SILENCE_MS;
  }

  // Ask the host which conversations have a turn in flight. Used when opening a
  // conversation (and on connect) so a panel that lost its stream — page reload,
  // or a turn left running in another conversation — can say so and offer Stop,
  // instead of showing a spinner that will never clear or hiding a live run.
  async _syncRunState() {
    if (!this._hostUp) return;
    let runs = [];
    let recent = [];
    try {
      const r = await fetch(backendBase() + "/agentY/runs", { cache: "no-store" });
      if (!r.ok) return;                       // older host: leave state alone
      const body = await r.json();
      runs = body.runs || [];
      recent = body.recent || [];
    } catch (_) { return; }
    // A pending question the host has no run for is a dead end: every message
    // typed from here would go to /agentY/reply, be refused, and never reach the
    // agent. "done" clears it at the source; this is what notices when that
    // event never arrives, and it is the only thing that can — nothing else runs
    // while the panel sits idle believing it owes an answer.
    if (this.activeAsk && !runs.some((x) => x.request_id === this.activeAsk)) {
      this.activeAsk = null;
      this._setBusy(this.streaming);
    }
    // Our own stream, silent past the keep-alive cadence, for a run the host no
    // longer has: the turn is over and its `done` did not arrive. Handled here
    // rather than left to the reader's `finally`, because the reader is exactly
    // what is stuck — parked on a read that will never return a byte and never
    // return EOF. Aborting it is what makes that `finally` run at all; without
    // the abort the fetch stays open and the recovery would be undone the moment
    // it finally resolved. Keyed on the request id, not the thread, so a turn
    // left running in another conversation is untouched.
    if (this._streamGoneQuiet() && this.curRequestId &&
        !runs.some((x) => x.request_id === this.curRequestId)) {
      const stranded = this.streamThreadId;
      try { if (this.abortController) this.abortController.abort(); } catch (_) {}
      this.abortController = null;
      this.streaming = false;
      this.streamThreadId = null;
      this.activeAsk = null;
      this._setBusy(false);
      this._clearStatus();
      // The answer itself is not lost — the host persisted it — so rebuild the
      // conversation from the message log rather than leaving the half-written
      // panel this stream stopped mid-way through. The notice goes on AFTER that
      // rebuild, which replaces the log wholesale and would otherwise wipe it.
      if (stranded && stranded === this.threadId) {
        await this._forgetStalePanel(stranded);
        await this._renderThread(stranded, true);
      }
      this._sys("_The turn finished, but its live connection went quiet — "
        + "this conversation has been reloaded from the host. You can send again._");
      this._loadThreads();
      this._maybeDispatchQueued();
      return;
    }
    // An adopted run belongs to the conversation it was adopted for, which is not
    // necessarily the one on screen now — reconcile it against that one, so
    // switching conversations can't strand it as un-clearable.
    const watched = (this._adoptedRun && this.streamThreadId) || this.threadId;
    const mine = runs.find((x) => x.thread_id === watched);
    // A turn here that started and ended between two polls — a lead woken
    // briefly by its shots — which this log, built before it, does not hold.
    if (!mine && !this.streaming && this._canWatch !== false) {
      const ctx = this._ctx();
      const missed = recent.find((x) => x.thread_id === watched && !this._seenRuns.has(x.request_id)
        && (x.ended || 0) > (ctx._builtAt || 0));
      if (missed) {
        this._seenRuns.add(missed.request_id);
        this._watchRun(missed);
        return;
      }
    }
    if (mine && !this.streaming && this._canWatch !== false) {
      // Running, but not by us: follow it from its start, live.
      const ctx = this._ctx();
      this._watchRun(mine).then((ok) => {
        if (ok) return;
        this._canWatch = false;          // an older host: adopt it as before
        this._as(ctx, () => this._syncRunState());
      });
    } else if (mine && !this.streaming) {
      // Running, but not by us — we cannot re-attach to an SSE stream we never
      // opened, so present it honestly and keep Stop reachable. Flagged as
      // adopted: the heartbeat is now the only thing that can notice it ending.
      this.curRequestId = mine.request_id;
      this.streamThreadId = this.threadId;
      this.streaming = true;
      this._adoptedRun = true;
      this.activeAsk = mine.awaiting_reply ? mine.request_id : null;
      this._setBusy(true);
      this._sys(mine.awaiting_reply
        ? "⏳ This conversation has a turn waiting on your reply."
        : "⏳ A turn is still running here. Its live output is not being streamed "
          + "to this panel — it will appear when the turn finishes, or press Stop.");
    } else if (!mine && this.streaming &&
               (this._adoptedRun || this.streamThreadId === this.threadId)) {
      // We think a turn is running but the host disagrees: it ended and we missed
      // the "done". Clear the frozen busy state.
      const wasAdopted = this._adoptedRun;
      const finished = this.streamThreadId;
      this.streaming = false;
      this._adoptedRun = false;
      this.streamThreadId = null;
      this.activeAsk = null;
      this._setBusy(false);
      this._clearStatus();
      // Nothing streamed an adopted turn, so its answer never reached the log.
      // The last panel snapshot for it is mid-turn (a frozen "thinking…"), so
      // drop that first and rebuild from the persisted messages — the complete
      // answer, minus the collapsible blocks. This is what the adopt branch
      // above promises with "it will appear when the turn finishes".
      if (wasAdopted && finished && finished === this.threadId) {
        await this._forgetStalePanel(finished);
        await this._renderThread(finished, true);
      }
      if (wasAdopted) {
        this._loadThreads();         // the turn may have retitled the conversation
        this._maybeDispatchQueued(); // anything typed while it ran, as on a normal "done"
      }
    }
  }

  // Discard a rendered panel that no longer reflects the conversation, in the
  // session cache and on the backend, so the next open falls back to the message
  // log instead of a stale snapshot.
  // Returns the backend write so a caller that re-renders straight afterwards can
  // await it — otherwise the re-read races the clear and restores what it dropped.
  // ── undo ─────────────────────────────────────────────────────────────────
  // The canvas as undo compares it: serialised the way ComfyUI saves it, with
  // the workflow it belongs to.
  _graphSnapshot() {
    try {
      if (!app.graph || typeof app.graph.serialize !== "function") return null;
      const graph = app.graph.serialize();
      let workflow = "";
      try {
        const active = (openWorkflows() || []).find((w) => w.active);
        workflow = active ? String(active.path || active.name || "") : "";
      } catch (_) {}
      return { graph, hash: graphHash(graph), workflow };
    } catch (_) {
      return null;
    }
  }

  // The host wrote this turn's checkpoint. Mark the message that started the
  // turn, so an undo can take the log back to exactly there — not to "the last
  // user message", which by then may be the /undo itself, or a message queued
  // behind this one.
  _noteCheckpoint(ev) {
    const tid = ev.thread_id || this.streamThreadId || this.threadId;
    this._pendingCheckpoint = { id: ev.id, threadId: tid };
    if (this._adoptedRun || tid !== this.threadId || !this._isRendering()) return;
    const flat = (t) => String(t || "").replace(/\s+/g, " ").trim();
    const want = flat(ev.text).slice(0, 30);
    const users = Array.from(this.logEl.querySelectorAll(".ay-msg.ay-user"))
      .filter((u) => !u.dataset.checkpoint);
    let target = null;
    for (let i = users.length - 1; i >= 0 && !target; i--) {
      if (want && flat(users[i].textContent).startsWith(want)) target = users[i];
    }
    if (!target && users.length) target = users[users.length - 1];
    if (target) target.dataset.checkpoint = String(ev.id);
  }

  // At the end of the turn, tell the host what the canvas looks like now. Undo
  // restores the old graph automatically only while the canvas still matches
  // this — so an edit made after the turn is never silently thrown away.
  _reportCheckpointCanvas() {
    const cp = this._pendingCheckpoint;
    this._pendingCheckpoint = null;
    if (!cp || !cp.threadId || cp.id == null) return;
    setTimeout(() => {
      const snap = this._graphSnapshot();
      if (!snap) return;
      fetch(backendBase() + "/agentY/threads/" + cp.threadId + "/checkpoint_canvas", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ checkpoint_id: cp.id, canvas_after_hash: snap.hash }),
      }).catch(() => {});
    }, CHECKPOINT_SETTLE_MS);
  }

  async undoLastStep() {
    if (!this.threadId) return;
    if (this.streaming) {
      this._sys("⏳ The agent is still working — stop it or let it finish, then undo.");
      return;
    }
    if (this.undoBtn) this.undoBtn.disabled = true;
    try {
      const r = await fetch(backendBase() + "/agentY/threads/" + this.threadId + "/undo", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: "{}",
      });
      const data = await r.json();
      for (const ev of data.events || []) this._onEvent(ev);
    } catch (e) {
      this._sys("❌ Undo failed: " + e);
    } finally {
      if (this.undoBtn) this.undoBtn.disabled = false;
    }
  }

  async _applyUndo(ev) {
    const tid = ev.thread_id || this.threadId;
    if (tid === this.threadId && this._isRendering()) {
      const mark = ev.checkpoint_id != null
        ? this.logEl.querySelector(`[data-checkpoint="${ev.checkpoint_id}"]`) : null;
      this.curAssistant = null;
      this.curStep = null;
      this._thinkStep = null;
      this._toolBlocks = {};
      this._consoleEl = null;
      this._clearStatus();
      if (mark) {
        while (mark.nextSibling) mark.nextSibling.remove();
        mark.remove();
      } else {
        // Rendered before this existed, or from the transcript: rebuild from what
        // the host now holds, which no longer includes the step.
        await this._renderThread(tid, true);
      }
      if (ev.message) this._sys(ev.message);
      this._savePanel();
    } else {
      this._forgetCtx(tid);
    }
    await this._undoCanvas(ev);
    this._loadThreads();
  }

  async _undoCanvas(ev) {
    const graph = ev.canvas_graph;
    if (!graph || !Array.isArray(graph.nodes)) return;
    const before = ev.canvas_before_hash || "";
    const after = ev.canvas_after_hash || "";
    if (before && after && before === after) return;  // that step never touched it
    const now = this._graphSnapshot();
    if (!now) return;
    if (before && now.hash === before) return;        // already as it was
    const sameTab = !ev.canvas_workflow || !now.workflow || ev.canvas_workflow === now.workflow;
    if (sameTab && after && now.hash === after) {
      if (await this._loadUndoGraph(graph)) this._sys("🧩 Canvas put back to how it was before that step.");
      return;
    }
    const why = !sameTab
      ? `that step ran in **${ev.canvas_workflow}**, which is not the workflow open now`
      : after ? "it has been edited since that step"
        : "there is no record of how that step left it, so an edit made since can't be ruled out";
    const btn = el("button", { className: "ay-btn", textContent: "Restore canvas anyway" });
    btn.addEventListener("click", async () => {
      btn.disabled = true;
      if (await this._loadUndoGraph(graph)) btn.textContent = "Canvas restored";
      else btn.disabled = false;
    });
    this.logEl.append(el("div", { className: "ay-msg ay-system ay-transient" }, [
      el("span", { innerHTML: mdToHtml(`🧩 Canvas left as it is — ${why}. `) }), btn,
    ]));
    this._scroll(true);
  }

  // Put a graph back into the OPEN workflow, the way ComfyUI's own Ctrl+Z does:
  // passing the active workflow keeps it in its tab (a name, or nothing, opens a
  // new temporary tab in current frontends), and clean/restore_view off keeps
  // outputs and the view where they are.
  async _loadUndoGraph(graph) {
    let workflow = null;
    try { workflow = (app.workflowManager && app.workflowManager.activeWorkflow) || null; } catch (_) {}
    try {
      await app.loadGraphData(graph, false, false, workflow,
        { showMissingNodesDialog: false, showMissingModelsDialog: false });
      return true;
    } catch (err) {
      console.error("[agentY] undo: loadGraphData failed:", err);
      this._sys("❌ Could not restore the canvas: " + err);
      return false;
    }
  }

  _forgetStalePanel(threadId) {
    if (!threadId) return Promise.resolve();
    this._forgetCtx(threadId);
    return fetch(backendBase() + "/agentY/threads/" + threadId + "/panel", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ html: "" }),
    }).catch(() => {});
  }

  async _stream(body) {
    // This invocation's claim on the shared streaming state. A "done" event can
    // dispatch a queued message (_maybeDispatchQueued), which starts the NEXT
    // stream from inside this one's read loop; when this one then reaches EOF its
    // `finally` would clear state — and null the abortController — now belonging
    // to the turn that replaced it, leaving a live turn that looks idle and can't
    // be stopped. Only the stream still holding the token may clear it.
    // Captured before the first await: from here on the panel may be showing
    // another conversation, and everything this stream does is done as this one.
    const ctx = this._ctx();
    const run = (fn) => this._as(ctx, fn);
    const token = ++this._streamToken;
    this.streaming = true;
    this._lastStreamAt = Date.now();   // see STREAM_SILENCE_MS
    this._adoptedRun = false;  // this one we own: the reader's EOF will end it
    this._stopping = false;
    this._thinkStep = null;
    this._toolBlocks = {};
    this._consoleEl = null;
    this._clearStatus();
    // The conversation this stream belongs to. On the very first turn the id is
    // assigned by the server and arrives in the "thread" event.
    this.streamThreadId = body.thread_id || this.threadId || null;
    // The canvas as it stands before this turn, kept by the host with the turn's
    // checkpoint so an undo can put it back. Not for a slash command: none of
    // them change anything on the canvas that would need restoring.
    if (body && body.canvas_graph === undefined
        && !String(body.message || "").trim().startsWith("/")) {
      const snap = this._graphSnapshot();
      if (snap) {
        body.canvas_graph = snap.graph;
        body.canvas_hash = snap.hash;
        body.canvas_workflow = snap.workflow;
      }
    }
    this.abortController = new AbortController();
    const signal = this.abortController.signal;
    this._setBusy(true);
    try {
      const resp = await fetch(backendBase() + "/agentY/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ client_id: panelClientId(), ...body }),
        signal,
      });
      if (!resp.ok || !resp.body) throw new Error("HTTP " + resp.status);
      await this._readSse(resp, ctx, run);
    } catch (e) {
      run(() => {
        // A user-initiated Stop aborts the fetch → don't show it as an error.
        if (!this._stopping && e.name !== "AbortError") {
          this._sys("❌ Connection error: " + e + `\n\nIs the agentY chat host running? (\`${HOST_INFO.run_script || "run_agent.ps1"}\`, ${backendBase()})`);
          this._startReconnect(false); // auto-recover the panel when the host is back
        }
      });
    } finally {
      run(() => {
        if (this._streamToken === token) {
          this.streaming = false;
          this.abortController = null;
          this._setBusy(false);
        }
      });
    }
  }

  // Feed one SSE response into conversation ctx until it ends.
  async _readSse(resp, ctx, run) {
    const reader = resp.body.getReader();
    const dec = new TextDecoder();
    let buf = "";
    let owned = null;   // the turn this reader is feeding
    try {
    while (true) {
      const { done, value } = await reader.read();
      // Any byte at all, keep-alive comments included — this is a liveness
      // clock, not an activity one.
      ctx._lastStreamAt = Date.now();
      if (done) break;
      buf += dec.decode(value, { stream: true });
      let idx;
      while ((idx = buf.indexOf("\n\n")) >= 0) {
        const frame = buf.slice(0, idx);
        buf = buf.slice(idx + 2);
        const line = frame.split("\n").find((l) => l.startsWith("data:"));
        if (line) {
          let ev = null;
          try { ev = JSON.parse(line.slice(line.indexOf(":") + 1).trim()); }
          catch (e) { console.error("[agentY] bad SSE frame", e); }
          if (!ev) continue;
          if (ev.type === "request" && ev.request_id && !owned) {
            // Another reader already has this turn (a re-mount or a status check
            // started a second follow of it), or it ended a moment ago and this is
            // its replay: drop this one rather than render the turn twice.
            const holder = this._openRuns.get(ev.request_id);
            const endedAt = this._endedRuns.get(ev.request_id) || 0;
            if ((holder && holder !== reader) || Date.now() - endedAt < 60000) {
              try { await reader.cancel(); } catch (_) {}
              return;
            }
            owned = ev.request_id;
            this._openRuns.set(owned, reader);
          }
          if (ev.type === "done" && owned) this._endedRuns.set(owned, Date.now());
          run(() => {
            try { this._onEvent(ev); }
            catch (e) { console.error("[agentY] bad SSE frame", e); }
          });
        }
      }
    }
    } finally {
      if (owned && this._openRuns.get(owned) === reader) this._openRuns.delete(owned);
    }
  }

  // Follow a turn this panel did not start — a shot, a lead woken by its shots,
  // a Slack turn, or our own after a reload — replayed from its start and then
  // live, exactly as if we had sent it. Resolves false when the host cannot
  // (an older host without the route), so the caller can fall back to adopting.
  async _watchRun(run_) {
    // Already being followed: a second reader would replay the turn from its
    // start into the same log, and its end would mark the first one idle.
    if (run_ && this._openRuns.has(run_.request_id)) return true;
    const ctx = this._ctx();
    const run = (fn) => this._as(ctx, fn);
    const token = ++this._streamToken;
    this.streaming = true;
    this._lastStreamAt = Date.now();
    this._adoptedRun = false;
    this._stopping = false;
    this._thinkStep = null;
    this._toolBlocks = {};
    this._consoleEl = null;
    this.curAssistant = null;
    this.curStep = null;
    this.curRequestId = run_.request_id;
    this.streamThreadId = run_.thread_id || this.threadId;
    this.activeAsk = run_.awaiting_reply ? run_.request_id : null;
    this.abortController = new AbortController();
    const signal = this.abortController.signal;
    this._setBusy(true);
    let opened = false;
    try {
      const resp = await fetch(backendBase() + "/agentY/runs/"
        + encodeURIComponent(run_.request_id) + "/stream?client=" + encodeURIComponent(panelClientId()),
        { cache: "no-store", signal });
      if (!resp.ok || !resp.body) return false;
      opened = true;
      await this._readSse(resp, ctx, run);
      return true;
    } catch (e) {
      return opened || e.name === "AbortError";
    } finally {
      run(() => {
        if (this._streamToken === token) {
          this.streaming = false;
          this.abortController = null;
          if (!opened) this.curRequestId = null;
          this._setBusy(false);
        }
      });
    }
  }

  // Button doubles as Send / Stop depending on state.
  _onSendBtn() {
    if (this.streaming && !this.activeAsk) this._stop();
    else this.send();
  }

  async _stop() {
    // Deliberately no `if (!this.streaming) return`. Stop is also the escape
    // hatch for a panel that only *looks* busy — a turn whose stream we lost —
    // and bailing out early there left no way to get the input back.
    const ctx = this._ctx();
    this._stopping = true;
    this._status("⏹ Stopping…");
    // Ask the backend to cancel the run (halts the agent loop + interrupts
    // ComfyUI). Target the stream's own conversation, which is not necessarily
    // the one on screen.
    let shotsStopped = [];
    try {
      const r = await fetch(backendBase() + "/agentY/stop", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          request_id: this.curRequestId,
          thread_id: this.streamThreadId || this.threadId,
        }),
      });
      if (r.ok) shotsStopped = ((await r.json()) || {}).shots_stopped || [];
    } catch (_) {}
    this._as(ctx, () => {
      // Stop consuming the SSE stream client-side.
      try { if (this.abortController) this.abortController.abort(); } catch (_) {}
      this._clearStatus();
      this._sys(shotsStopped.length ? "⏹ Stopped — and its shots: " + shotsStopped.join(", ") + "."
        : "⏹ Stopped.");
      this.curAssistant = null;
      this.curStep = null;
      this.streaming = false;
      this._adoptedRun = false;
      this.streamThreadId = null;
      this.activeAsk = null;   // a pending question dies with the run
      this._setBusy(false);
      this._savePanel();
    });
  }

  _setBusy(b) {
    // While a turn is running (and not waiting on a reply) the button becomes a
    // Stop button; otherwise it's the Send/reply button. Always clickable.
    const stopMode = b && !this.activeAsk;
    this._setWorking(stopMode); // blinking caret while the agent is actively working
    this._refreshThreadDots();
    // The composer belongs to the conversation on screen; one running off-screen
    // has its caret and its dot, and leaves the button alone.
    if (this._ctx() !== this._viewCtx) return;
    this.sendBtn.disabled = false;
    setButtonIcon(this.sendBtn, stopMode ? "stop" : "send", stopMode ? "⏹ Stop" : "Send");
    this.sendBtn.classList.toggle("ay-stop", stopMode);
    // Cue the user that typing now queues (rather than doing nothing) — the input
    // stays live so a message can be lined up mid-turn and auto-sent on completion.
    if (this.input) {
      this.input.placeholder = stopMode
        ? "Type to queue — sends when this turn finishes…"
        : "Message agentY…  (type / for commands)";
    }
    // Don't allow a model switch mid-turn.
    if (this.modelSel) this.modelSel.disabled = b;
    if (this.targetSel) this.targetSel.disabled = b;
  }

  // ── sending ──────────────────────────────────────────────────────────────────
  // `item`: a message queued in this conversation while its turn ran, sent now —
  // possibly while another conversation is on screen, so it must not read or
  // clear the composer, which holds whatever is being typed there.
  async send({ item = null } = {}) {
    const text = item ? String(item.text || "").trim() : this.input.value.trim();
    const atts = item ? (item.attachments || []) : this.attachments;
    // One-shot: set by the "Dry run" entry on the hooks button, consumed here so
    // the next message is an ordinary run again. Read before every early return —
    // a /help or an ask-reply must not leave it armed for something unrelated.
    const dryRun = item ? !!item.dryRun : !!this._dryRunOnce;
    if (!item) this._dryRunOnce = false;
    // One-shot, like dryRun: Ctrl/⌘+Enter during a turn sends this urgently.
    const urgent = item ? false : !!this._urgentOnce;
    if (!item) this._urgentOnce = false;
    const ctx = this._ctx();

    // First send is a user gesture — a good moment to ask (once) for browser-
    // notification permission so background auto-drops (e.g. Magnific finishing
    // minutes later) can raise an OS pop-up even when this tab isn't focused.
    this._ensureNotifyPermission();

    // /help (or /docs) — open the usage guide in a new browser tab. Handled
    // entirely client-side; calling window.open here (inside the send() gesture
    // stack) sidesteps the popup blocker, and the command never reaches the agent.
    if (/^\/(help|docs)\s*$/i.test(text)) {
      this._openDocs();
      this.input.value = "";
      this._autosize();
      this._hidePop();
      return;
    }

    // The viewers — /history, /memory, /project_memory, /costs. Client-side, like
    // /help: window.open only survives the popup blocker inside the gesture that
    // asked for it, and there is nothing here for the agent to do. The user
    // message is echoed so the transcript still shows what was asked for.
    const viewer = viewerCommand(text);
    if (viewer) {
      this._userMsg(text.trim());
      const open = window[viewer.opener];
      if (open) {
        open();
        this._sys(viewer.done);
      } else {
        this._sys(`⚠️ The ${viewer.label} isn't loaded — reload the page.`);
      }
      this.input.value = "";
      this._autosize();
      this._hidePop();
      return;
    }

    // Pin this turn to the graph it was started FROM, before anything can move
    // it. The agent opens its own workflows on the canvas (autograph, a filed dry
    // run, a bake), and ComfyUI makes each opened workflow the ACTIVE one — so
    // `app.graph` half way through a turn is no longer the graph the user was
    // working on. Every node the turn produces belongs to the graph that asked
    // for it, not to whatever happens to be in front at the moment it lands.
    this._turnGraph = app.graph || null;
    this._saidOffscreen = false;
    const canvasInputs = this._collectCanvasInputs();
    const canvasHooks = this._collectCanvasHooks();
    const canvasSelection = this._collectCanvasSelection();
    if (!text && atts.length === 0 && canvasInputs.length === 0 &&
        canvasHooks.length === 0) return;

    // Answering an interactive ask → side-channel reply; the SSE stream continues.
    if (this.activeAsk) {
      const rid = this.activeAsk;
      this.activeAsk = null;
      this._setBusy(this.streaming); // reply sent → back to Stop while it continues
      this._userMsg(text || "(continue)");
      this.input.value = "";
      this._autosize();
      // 404 means nobody is waiting on that id any more — the turn that asked has
      // ended. The message must not evaporate here: this route is a side channel
      // into a live turn, and with no turn behind it the text simply never
      // reaches the agent, silently, and does so again for every message after.
      // "done" now clears activeAsk so this should not arise; a `done` lost on
      // the wire is exactly when it would, and exactly when swallowing the
      // message is least affordable. So send it as an ordinary one instead.
      let stale = false;
      try {
        const r = await fetch(backendBase() + "/agentY/reply", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ request_id: rid, text }),
        });
        stale = r.status === 404;
      } catch (e) { this._sys("❌ Reply failed: " + e); }
      if (!stale) return;
      if (!text && !this.attachments.length) return;  // nothing to re-send
      this._skipEcho = true;          // it is already in the log, one line up
      this._dryRunOnce = dryRun;      // consumed at the top of this call; re-arm it
      this.input.value = text;
      return this.send();
    }

    // A turn is already running (and we're not answering an ask): hand the message
    // to it NOW. The agent reads it at its next step — or is woken for it while
    // ComfyUI renders. Slash commands and dry runs are not things to say to a
    // running turn; those, and a message the turn can no longer take, queue.
    if (this.streaming) {
      if (!text && !atts.length) return;
      if (item) { this._queue.unshift(item); this._renderQueue(); return; }
      if (dryRun || text.startsWith("/") || !this.curRequestId) {
        this._queueMessage(text, { dryRun });
        return;
      }
      await this._sendIntoTurn(text, atts.slice(), urgent);
      return;
    }
    const imgs = atts.map((a) => a.path);
    const noteParts = [];
    if (atts.length) noteParts.push(`${atts.length} image(s) attached`);
    if (canvasInputs.length) {
      const ni = canvasInputs.filter((c) => c.kind === "image").length;
      const nv = canvasInputs.length - ni;
      const bits = [];
      if (ni) bits.push(`${ni} image`);
      if (nv) bits.push(`${nv} video`);
      noteParts.push(`${bits.join(" + ")} from canvas`);
    }
    if (canvasHooks.length) noteParts.push(`${canvasHooks.length} canvas hook(s)`);
    if (dryRun) noteParts.push("dry run — builds everything, generates nothing");
    const selNote = this._describeSelection(canvasSelection);
    // Already in the log if this came back from a mid-run send that arrived too
    // late; echoing it again would show the same message twice.
    const skipEcho = item ? !!item.echoed : this._skipEcho;
    if (!item) this._skipEcho = false;
    if (!skipEcho) this._userMsg(text
      + (noteParts.length ? `  \n_(${noteParts.join(", ")})_` : "")
      + (selNote ? `  \n${selNote}` : ""));
    if (!item) {
      this.input.value = "";
      this._autosize();
      this.attachments = [];
      this._renderAttachments();
      this._hidePop();
    }
    // Mark these canvas files as consumed so an unchanged, still-selected node
    // isn't re-sent on the next message.
    for (const ci of canvasInputs) if (ci._nodeId != null) this._consumed[ci._nodeId] = ci.value;
    // Always capture the on-canvas graph as an API prompt so the agent can act
    // on it — hooks drive the "run my canvas graph" path, and "add the workflow
    // open in the canvas" (chat or /add_workflow canvas <name>) needs it too.
    // graphToPrompt() is what ComfyUI runs on every Queue, so the cost is negligible.
    const canvasPrompt = await this._captureCanvasGraph();
    // Which workflows are open in ComfyUI's tabs. The prompt above is the ACTIVE
    // one and cannot say whether it was one of five — so a request about "the
    // other workflow" would otherwise be answered about this one, confidently.
    let openTabs = [];
    try { openTabs = openWorkflows(); } catch (_) {}
    // As the conversation that sent it: the awaits above may have let the panel
    // switch to another one.
    await this._as(ctx, () => this._stream({
      thread_id: this.threadId,
      message: text,
      image_paths: imgs,
      canvas_inputs: canvasInputs.map((c) => ({ value: c.value, kind: c.kind })),
      canvas_hooks: canvasHooks,
      canvas_selection: canvasSelection,
      history_selection: this._historySelection(),
      viewer_state: this._viewerState(),
      canvas_prompt: canvasPrompt,
      open_workflows: openTabs,
      dry_run: dryRun,
    }));
  }

  // Open the usage guide in a new browser tab (backs the /help command).
  _openDocs() {
    this._userMsg("/help");
    let win = null;
    try { win = window.open(DOCS_URL, "_blank", "noopener"); } catch (_) {}
    if (win) {
      this._sys(`📖 Opened the [agentY usage guide](${DOCS_URL}) in a new tab.`);
    } else {
      // Popup blocked / unavailable — surface a clickable link instead.
      this._sys(`📖 agentY usage guide: [${DOCS_URL}](${DOCS_URL})`);
    }
  }

  // ── attachments ──────────────────────────────────────────────────────────────
  async _onFiles() {
    const files = Array.from(this.fileInput.files);
    this.fileInput.value = "";
    await this.attachFiles(files);   // agent_panel_host.js: the same path a dropped file takes
  }
  _renderAttachments() {
    this.attachEl.innerHTML = "";
    this.attachments.forEach((a, i) => {
      const chip = el("span", { className: "ay-chip", textContent: "📎 " + a.name + "  ✕" });
      chip.style.cursor = "pointer";
      chip.title = "remove";
      chip.addEventListener("click", () => { this.attachments.splice(i, 1); this._renderAttachments(); });
      this.attachEl.append(chip);
    });
  }

  // ── canvas selection → inputs ─────────────────────────────────────────────────
  // Selecting Load Image / Load Video node(s) on the ComfyUI graph feeds their
  // file(s) to the agent as inputs — same as attaching them — in selection order.
  _ensureSelectionTracking() {
    const canvas = app.canvas;
    if (!canvas || canvas.__agentYSelHook) return;
    canvas.__agentYSelHook = true;
    const prev = canvas.onSelectionChange;
    canvas.onSelectionChange = (sel) => {
      try { if (prev) prev.call(canvas, sel); } catch (_) {}
      try {
        const ids = sel ? Object.keys(sel).map(Number) : [];
        const idset = new Set(ids);
        const prevSet = new Set(this._selOrder);
        // Drop deselected, then append newly-selected in the order they appear.
        // For click-by-click selection each change adds exactly one node, so the
        // resulting order is the true selection order.
        this._selOrder = this._selOrder.filter((id) => idset.has(id));
        for (const id of ids) {
          if (!this._selOrder.includes(id)) this._selOrder.push(id);
          if (!prevSet.has(id)) delete this._consumed[id]; // re-selecting re-arms a node
        }
      } catch (_) {}
    };
  }

  _orderedSelectedNodes() {
    this._ensureSelectionTracking();
    const canvas = app.canvas, graph = app.graph;
    if (!canvas || !graph) return [];
    const selIds = new Set();
    if (canvas.selected_nodes) for (const k of Object.keys(canvas.selected_nodes)) selIds.add(Number(k));
    if (canvas.selectedItems && canvas.selectedItems.forEach)
      canvas.selectedItems.forEach((it) => { if (it && it.id != null && it.widgets !== undefined) selIds.add(Number(it.id)); });
    if (selIds.size === 0 && graph._nodes) for (const n of graph._nodes) if (n && n.is_selected) selIds.add(Number(n.id));
    const ordered = [], seen = new Set();
    const getNode = (id) => (graph.getNodeById ? graph.getNodeById(id) : (graph._nodes || []).find((n) => Number(n.id) === id));
    for (const id of (this._selOrder || [])) if (selIds.has(id) && !seen.has(id)) { seen.add(id); const n = getNode(id); if (n) ordered.push(n); }
    for (const id of selIds) if (!seen.has(id)) { seen.add(id); const n = getNode(id); if (n) ordered.push(n); }
    return ordered;
  }

  _loaderInfo(node) {
    const t = String((node && (node.type || node.comfyClass)) || "");
    if (!/load/i.test(t)) return null;
    const widgets = node.widgets || [];
    const get = (names) => {
      for (const nm of names) {
        const w = widgets.find((x) => x && x.name === nm && x.value != null && String(x.value).trim() !== "");
        if (w) return String(w.value);
      }
      return null;
    };
    if (/video/i.test(t)) {
      const v = get(["video", "file", "path", "filename"]);
      if (v) return { value: v, kind: "video", name: node.title || t };
    }
    const iv = get(["image", "file", "filename"]);
    if (iv) return { value: iv, kind: "image", name: node.title || t };
    const vv = get(["video", "path"]);
    if (vv) return { value: vv, kind: "video", name: node.title || t };
    return null;
  }

  _collectCanvasInputs() {
    const out = [];
    for (const n of this._orderedSelectedNodes()) {
      const info = this._loaderInfo(n);
      if (!info) continue;
      // Skip a still-selected node whose file was already sent unchanged, so a
      // follow-up message doesn't silently re-attach it (attach-once semantics).
      if (this._consumed[n.id] === info.value) continue;
      info._nodeId = n.id;
      out.push(info);
    }
    return out;
  }

  // What to call a node in a summary: the title the user sees on the canvas,
  // falling back to its type. Works on both a live litegraph node and the
  // snapshot objects _collectCanvasSelection produces.
  _nodeLabel(n, cap) {
    const type = String((n && (n.type || n.comfyClass)) || "");
    let name = String((n && n.title) || "").trim() || type || "node";
    if (name.length > cap) name = name.slice(0, cap - 1) + "…";
    return { name, type };
  }

  // Summarise everything selected on the canvas, for the note under the message
  // just sent. The counts next to it describe something much narrower — the
  // loader nodes whose file is being attached as an input — so every other
  // selected node (the prompt you are about to ask about, the sampler you just
  // tweaked) was invisible here, and a selection of five could read "1 image".
  _describeSelection(sel) {
    if (!sel || !sel.length) return "";
    const MAX = 10;
    const labels = sel.slice(0, MAX).map((n) => {
      // Backticks are a code chip; everything else in the label stays literal,
      // since mdToHtml only parses code, bold and links.
      const { name } = this._nodeLabel(n, 34);
      return "`#" + n.id + " " + name.replace(/`/g, "") + "`";
    });
    const rest = sel.length - labels.length;
    if (rest > 0) labels.push(`+${rest} more`);
    return `🔲 ${sel.length} node${sel.length === 1 ? "" : "s"} selected: ${labels.join(", ")}`;
  }

  // A live read-out of the canvas selection above the composer: what the agent
  // will be told about when you press send, visible before you send anything.
  //
  // Polled rather than driven off onSelectionChange alone. That callback is the
  // right signal when it fires, but it does not fire on every path a selection
  // can change — clearing it by clicking empty canvas, undo, a node deleted out
  // from under it — and a selection bar showing nodes you no longer have
  // selected is worse than no bar at all. Two reads a second of already-in-memory
  // canvas state is not a cost worth optimising against that.
  _startSelectionIndicator() {
    try { this._ensureSelectionTracking(); } catch (_) {}
    const tick = () => {
      if (!this.selBarEl || !this.selBarEl.isConnected) return;
      let nodes = [];
      try { nodes = this._orderedSelectedNodes(); } catch (_) { nodes = []; }
      const sig = this._selectionSignature(nodes);
      if (sig === this._selSig) return;
      this._selSig = sig;
      this._renderSelectionBar(nodes);
    };
    try { tick(); } catch (_) {}
    // The canvas may not exist yet when the panel is built; polling means that
    // resolves itself on the next tick instead of needing a ready signal.
    this._selTimer = setInterval(tick, 500);
  }

  // Redraw only when the selection actually changed. Title and type both count:
  // renaming a selected node should refresh the bar, not just selecting another.
  _selectionSignature(nodes) {
    return (nodes || []).map((n) => `${n.id}:${n.title || n.type || ""}`).join("|");
  }

  _renderSelectionBar(nodes) {
    const bar = this.selBarEl;
    if (!bar) return;
    bar.innerHTML = "";
    if (!nodes.length) { bar.style.display = "none"; return; }
    bar.style.display = "flex";
    const MAX = 12;
    bar.append(el("span", { className: "ay-selcount", textContent: `🔲 ${nodes.length} selected` }));
    for (const n of nodes.slice(0, MAX)) {
      const { name, type } = this._nodeLabel(n, 26);
      const chip = el("span", { className: "ay-chip ay-selchip", textContent: `#${n.id} ${name}` });
      chip.title = `#${n.id} · ${type || "?"}`;   // full type on hover
      bar.append(chip);
    }
    if (nodes.length > MAX)
      bar.append(el("span", { className: "ay-selmore", textContent: `+${nodes.length - MAX} more` }));
  }

  // What the user picked in a history panel (the ComfyUI Image Viewer's strip, ComfyUI's
  // assets sidebar), or null - agent_history_selection.js. Never throws: a turn
  // must not fail over a panel that is not there.
  _historySelection() {
    try { return collectHistorySelection(); } catch (_) { return null; }
  }

  // What the ComfyUI Image Viewer shows (tab, item, frame, range, marks), or null while it
  // is closed - agent_viewer_state.js. Never throws, like the selection above.
  _viewerState() {
    try { return collectViewerState(); } catch (_) { return null; }
  }

  // Snapshot every selected node (ANY type) with its widget parameter values, so
  // the agent can read and — via set_canvas_node_params → the canvas_patch SSE
  // event — write back arbitrary parameters (e.g. read/alter a prompt node).
  _collectCanvasSelection() {
    const out = [];
    for (const n of this._orderedSelectedNodes()) {
      // Include EVERY selected node — even ones with no readable/editable widgets
      // (a Reroute, Note, …) — so the agent's summary covers all of them.
      out.push({
        id: String(n.id),
        type: String((n && (n.type || n.comfyClass)) || ""),
        title: String((n && n.title) || ""),
        widgets: this._widgetSnapshot(n),
      });
    }
    return out;
  }

  // True when *w* is a menu whose current value is not one of its options.
  _offMenu(w, value = w && w.value) {
    return !!(w && w.options && Array.isArray(w.options.values) && value != null
      && value !== "" && typeof value !== "object" && !w.options.values.includes(value));
  }

  // A file the agent put into ComfyUI's input dir during the turn is not in the
  // menus the page loaded at start, so ComfyUI marks the node as broken — red
  // outline, and "Workflow contains missing resources" (⚠) on Run — although the
  // server has the file and the graph runs. Refresh the menus (what pressing R
  // does), then clear both marks on the nodes whose values are all options now.
  // Pressing R alone clears neither: the ⚠ comes from the frontend's own
  // missing-media / missing-model stores, which only a node edit re-checks.
  // A file that really is missing stays marked.
  _freshenMenus(nodes) {
    const hit = [...new Set((nodes || []).filter(Boolean))];
    if (!hit.length || typeof app.refreshComboInNodes !== "function") return;
    Promise.resolve(app.refreshComboInNodes()).then(() => {
      const fine = hit.filter((n) => !(n.widgets || []).some((w) => this._offMenu(w)));
      for (const n of fine) n.has_errors = false;
      const stores = this._piniaStores();
      for (const n of fine) {
        try { stores?.get("missingMedia")?.removeMissingMediaByNodeId(String(n.id)); } catch (_) {}
        try { stores?.get("missingModel")?.removeMissingModelsByNodeId(String(n.id)); } catch (_) {}
      }
      try { this._targetGraph().setDirtyCanvas(true, true); } catch (_) {}
    }).catch((err) => console.warn("[agentY] could not refresh ComfyUI's menus:", err));
  }

  // The frontend's Pinia stores (a Map by store id), or null. Not an extension
  // API: found through the Vue app mounted in the page, so every use is guarded.
  _piniaStores() {
    try {
      const host = document.querySelector("#vue-app")
        || [...document.body.children].find((e) => e.__vue_app__);
      return host?.__vue_app__?.config?.globalProperties?.$pinia?._s || null;
    } catch (_) {
      return null;
    }
  }

  // Apply an agent-initiated node edit to the live graph (no refresh, no re-queue).
  // Tell the host what became of a canvas patch: it is fire-and-forget otherwise,
  // and the agent was told "applied" whether or not any page drew it.
  async _ackPatch(ev, res, err) {
    const missed = (res && res.missed) || [];
    const ok = !err && (res == null ? true : !!res.ok);
    try {
      await fetch(backendBase() + "/agentY/canvas_ack", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ patch_id: ev.patch_id, ok, applied: res && res.applied,
                               missed, error: err ? String(err) : "",
                               duplicated: (res && res.duplicated) || [] }),
      });
    } catch (_) {}
  }

  _applyCanvasPatch(ev) {
    const graph = this._targetGraph();
    const nid = Number(ev.node_id);
    const node = graph && (graph.getNodeById
      ? graph.getNodeById(nid)
      : (graph._nodes || []).find((n) => Number(n.id) === nid));
    if (!node) {
      this._sys(`⚠️ Could not apply edit — node #${ev.node_id} is no longer on the canvas.`);
      return { ok: false, missed: [`node #${ev.node_id} is not on the canvas`] };
    }
    const params = ev.params || {};
    const applied = [];
    let offMenu = false;
    for (const [name, value] of Object.entries(params)) {
      const w = (node.widgets || []).find((x) => x && x.name === name);
      if (!w) continue; // unknown widget on this node — skip
      // Keep combo widgets valid: register a new option value if needed.
      if (this._offMenu(w, value)) {
        w.options.values.push(value);
        offMenu = true;
      }
      w.value = value;
      try { if (w.callback) w.callback(value, app.canvas, node); } catch (_) {}
      applied.push(name);
    }
    if (offMenu) this._freshenMenus([node]);
    this._targetGraph().setDirtyCanvas(true, true);
    const title = (node.title || node.type || ("#" + ev.node_id));
    if (applied.length) {
      this._sys(`✏️ Updated **${title}** — set ${applied.map((a) => "`" + a + "`").join(", ")}.`);
    } else {
      this._sys(`⚠️ No matching widget on **${title}** to update.`);
    }
    return { ok: applied.length > 0, applied: applied.length,
             missed: applied.length ? [] : [`no matching widget on ${title}`] };
  }

  // A `review` hook stopped the chain. Put what the stage produced into an
  // "agentY image collector" beside that hook and wire it into the hook's anchor,
  // so the node the user edits IS the input the next stage will read.
  //
  // Re-used, not re-created, when a halt happens again at the same hook: the node
  // is found by the `agentY_review_key` property rather than by position or title,
  // so the user is free to move it, rename it, or wire it somewhere else as well.
  // Creating a second one each time would leave the canvas with a pile of stale
  // ballots and no way to tell which one is being read.
  _reviewCollector(ev) {
    const LG = window.LiteGraph;
    const graph = this._targetGraph();
    const files = (ev.files || []).map(String).filter(Boolean);
    if (!graph || !LG) return;
    const key = String(ev.collector_key || "");
    const TYPE = "AgentYImageCollector";
    if (!LG.registered_node_types || !LG.registered_node_types[TYPE]) {
      this._sys("⚠️ The **agentY image collector** node isn't registered, so there is "
        + "nowhere to put the outputs for review. Update the agentY extension.");
      return;
    }
    const hookId = String(ev.hook_node_id || "");
    const hook = (graph._nodes || []).find((n) => n && String(n.id) === hookId) || null;

    let node = (graph._nodes || []).find(
      (n) => n && n.properties && n.properties.agentY_review_key === key);
    const fresh = !node;
    if (!node) {
      node = LG.createNode(TYPE);
      if (!node) return;
      node.properties = node.properties || {};
      node.properties.agentY_review_key = key;
      graph.add(node);
      markAgentDrop(node);
      node.pos = this._dropPos(hook, node);
      node.title = "review — pick what continues";
    }
    const w = (node.widgets || []).find((x) => x && x.name === "files");
    if (w) {
      w.value = files.join("\n");
      try { if (w.callback) w.callback(w.value, app.canvas, node); } catch (_) {}
    }
    // Wire it into the review hook's anchor, so the choice is visibly the thing
    // that feeds the rest of the chain. Only on creation: if the user has since
    // rewired it deliberately, that is their graph and not ours to correct.
    const wired = fresh && hook ? wireIntoAnchor(node, hook) : false;
    graph.setDirtyCanvas(true, true);
    window.agentYReviewHalted = true;
    try {
      window.dispatchEvent(new CustomEvent("agentY:review", { detail: { halted: true } }));
    } catch (_) {}
    this._sys(
      `⏸️ **Stopped for review** — ${files.length} output(s) are in the `
      + `**${node.title}** collector`
      + (wired
        ? `, wired into hook #${hookId}`
        : ` (it could **not** be wired into hook #${hookId} — connect its output to a `
          + "free `anchor` on that hook yourself, or the next stage will not read it)")
      + ". Remove the rows you don't want, add your own files or reorder them, then "
      + "say **continue** — or **stop** to end the run here."
    );
  }

  // Remove nodes the agent was asked to delete.
  //
  // Wrapped in beforeChange/afterChange, which is what ComfyUI's changeTracker
  // listens to for Ctrl+Z. The extension has never called these for any of its
  // canvas edits, so none of them were undoable; it matters most here, because
  // this is the only one that destroys something. (The others are worth wrapping
  // too — a separate job, and not one to do in the same change as deletion.)
  // run_python_node: the snippet has already run on the host; this puts the
  // node on the canvas with the same code and wiring, showing what it produced,
  // so the user can read it, edit it and run it again with their graph.
  _placePythonNode(ev) {
    const LG = window.LiteGraph;
    const graph = this._targetGraph();
    if (!graph) return;
    if (!LG || !LG.registered_node_types || !LG.registered_node_types["AgentYPython"]) {
      this._sys("⚠️ The snippet ran, but this ComfyUI has no **agentY python** node "
        + "registered — `git pull` the agentY-comfyuiConnect extension and restart ComfyUI "
        + "to place it on the canvas.");
      return;
    }
    let node;
    try {
      node = LG.createNode("AgentYPython");
      graph.add(node);
    } catch (e) {
      this._sys(`⚠️ Could not add the agentY python node: ${e}`);
      return;
    }
    const code = (node.widgets || []).find((x) => x && x.name === "code");
    if (code) {
      code.value = String(ev.code || "");
      try { if (code.callback) code.callback(code.value, app.canvas, node); } catch (_) {}
    }
    if (ev.title) node.title = String(ev.title);
    const byId = (id) => (graph.getNodeById && graph.getNodeById(Number(id)))
      || (graph._nodes || []).find((n) => n && String(n.id) === String(id));
    const missed = [];
    let first = null;
    (ev.inputs || []).forEach((src, i) => {
      const from = byId(src.node_id);
      if (!from) { missed.push(`in${i} ← #${src.node_id}`); return; }
      first = first || from;
      // The slots auto-grow on connection; a node fresh from createNode may not
      // have the next one yet, so add it under the name the schema gives it.
      const name = `inputs.in${i}`;
      let slot = (node.inputs || []).findIndex((x) => x && (x.name === name || x.name === `in${i}`));
      if (slot < 0) {
        try { node.addInput(name, "*"); } catch (_) {}
        slot = (node.inputs || []).findIndex((x) => x && x.name === name);
      }
      let ok = false;
      try { ok = slot >= 0 && !!from.connect(Number(src.output) || 0, node, slot); } catch (_) {}
      if (!ok) missed.push(`in${i} ← #${src.node_id}`);
    });
    markAgentDrop(node);
    node.pos = this._dropPos(first, node);
    showPythonResult(node, ev.result || []);
    graph.setDirtyCanvas(true, true);
    this._sys("🐍 Placed an **agentY python** node with the snippet on the canvas"
      + (missed.length ? ` — could not wire ${missed.join(", ")}; connect those by hand.` : "."));
  }

  // edit_canvas_graph: add nodes and change wires on the open graph. The server
  // has already checked every op against /object_info and given each new node an
  // id one past the graph's highest; the node is created under that id so the
  // ops that wire it (and the agent's next read of the canvas) agree with what is
  // here. If the id is taken after all, LiteGraph assigns another and the map
  // below carries the difference through the rest of this patch.
  _editGraph(ev) {
    const LG = window.LiteGraph;
    const graph = this._targetGraph();
    if (!graph || !LG) return { ok: false, missed: ["no workflow is open on this page"] };
    const byId = (id) => (graph.getNodeById && graph.getNodeById(Number(id)))
      || (graph._nodes || []).find((n) => n && String(n.id) === String(id));
    const made = {};
    const node = (id) => made[String(id)] || byId(id);
    const added = [], wired = [], missed = [], replaced = [];
    const offMenu = [];      // nodes given a file the page's menus don't list yet
    const placeOf = {};      // where a removed node stood, for the one that replaces it
    const fresh = [];        // new nodes that take no one's place: laid out together below
    const nearOf = new Map();   // ...and the node each was asked to go beside (the fallback)
    const changed = typeof graph.beforeChange === "function"
      && typeof graph.afterChange === "function";
    if (changed) { try { graph.beforeChange(); } catch (_) {} }
    try {
      for (const op of ev.ops || []) {
        if (op.op === "remove") {
          // Only as part of a replacement: the host follows it with the node
          // that takes this one's place, id and wires.
          const n = node(op.node);
          if (!n) { missed.push(`remove #${op.node} (not on the graph)`); continue; }
          placeOf[String(op.node)] = { pos: [n.pos[0], n.pos[1]], type: n.type };
          try { graph.remove(n); } catch (_) {}
          delete made[String(op.node)];
          continue;
        }
        if (op.op === "add") {
          let n = null;
          // A copy of a media source (the host's duplicate_sources): the node
          // itself cloned, so it shows what the original shows - its preview, a
          // video's frame range - and not only the values the host knows of.
          const orig = op.duplicate_of != null ? byId(op.duplicate_of) : null;
          if (orig && typeof orig.clone === "function") {
            try { n = orig.clone(); } catch (_) { n = null; }
            if (n && n.properties) delete n.properties.agentY_output;
          }
          if (!n) { try { n = LG.createNode(op.class_type); } catch (_) {} }
          if (!n) { missed.push(`add ${op.class_type} (not registered here)`); continue; }
          if (!byId(op.node_id)) n.id = Number(op.node_id);
          graph.add(n);
          made[String(op.node_id)] = n;
          for (const [name, value] of Object.entries(op.params || {})) {
            const w = (n.widgets || []).find((x) => x && x.name === name);
            if (!w) continue;
            if (this._offMenu(w, value)) offMenu.push(n);
            w.value = value;
            try { if (w.callback) w.callback(value, app.canvas, n); } catch (_) {}
          }
          markAgentDrop(n);
          const was = op.at != null ? placeOf[String(op.at)] : null;
          if (was) {
            n.pos = [was.pos[0], was.pos[1]];
            replaced.push(`#${n.id} ${was.type} → ${n.type}`);
          } else {
            n.pos = this._viewCorner();    // for now: _placeChain puts it in its place below
            fresh.push(n);
            if (op.near != null) nearOf.set(n, op.near);
            added.push(`#${n.id} ${n.type}`
              + (orig ? ` (a copy of #${orig.id}, which is in use - the original is unchanged)` : ""));
          }
        } else if (op.op === "connect") {
          const from = node(op.from), to = node(op.to);
          let slot = to ? (to.inputs || []).findIndex((i) => i && i.name === op.input) : -1;
          // A slot of a V3 autogrow group (`model.reference_images.image_2`) only
          // exists once its neighbour is wired - a node loaded or created fresh has
          // the first, or none. The name is the address the API prompt uses, so
          // add the socket under it, as ComfyUI's own growth would.
          if (to && slot < 0 && String(op.input || "").includes(".")) {
            try {
              to.addInput(String(op.input), op.slot_type || "*");
              slot = (to.inputs || []).findIndex((i) => i && i.name === op.input);
            } catch (_) { slot = -1; }
          }
          let ok = false;
          try { ok = !!(from && slot >= 0 && from.connect(Number(op.output) || 0, to, slot)); } catch (_) {}
          if (ok) wired.push(`#${from.id} → #${to.id}.${op.input}`);
          else missed.push(`#${op.from} → #${op.to}.${op.input}`);
        } else if (op.op === "disconnect") {
          const n = node(op.node);
          const slot = n ? (n.inputs || []).findIndex((i) => i && i.name === op.input) : -1;
          try { if (slot >= 0) n.disconnectInput(slot); } catch (_) {}
        }
      }
    } finally {
      if (changed) { try { graph.afterChange(); } catch (_) {} }
    }
    // A whole workflow put into the graph: lay it out as the agent's own
    // workflows are, below what is there, in a group of its own.
    let blockName = null;
    let duplicated = [];
    if (ev.block && ev.block.slots) {
      try { blockName = this._layoutBlock(ev.block, made); } catch (err) {
        console.warn("[agentY] could not lay out the inserted workflow:", err);
      }
    } else if (fresh.length) {
      // Anything else that is new: one block, in free space (agent_layout.js).
      try {
        const placed = this._placeChain(graph, ev, fresh, byId, made);
        blockName = placed.group;
        duplicated = placed.duplicated;
        for (const d of duplicated) added.unshift(`#${d.id} copy of #${d.of} (no room beside it)`);
      } catch (err) {
        console.warn("[agentY] could not lay out the new nodes:", err);
        for (const n of fresh) {
          try { n.pos = this._dropPos(nearOf.has(n) ? node(nearOf.get(n)) : null, n); } catch (_) {}
        }
      }
    }
    if (offMenu.length) this._freshenMenus(offMenu);
    graph.setDirtyCanvas(true, true);
    const why = ev.reason ? ` — ${ev.reason}` : "";
    this._sys("🔧 Edited the graph" + why + ": "
      + [replaced.length ? `replaced ${replaced.join(", ")}` : "",
         added.length ? `added ${added.join(", ")}` : "",
         wired.length ? `wired ${wired.length} input${wired.length === 1 ? "" : "s"}` : "",
         blockName ? `in group **${blockName}**` : ""]
        .filter(Boolean).join("; ")
      + (missed.length ? `. ⚠️ Could not apply: ${missed.join(", ")} — do those by hand.` : ".")
      + " **Ctrl+Z** undoes it.");
    const n = added.length + wired.length + replaced.length;
    // `duplicated`: copies the page made itself - the host's copy of the graph
    // learns of them from this answer (canvas_edit.record_duplicates).
    return { ok: n > 0 || !(ev.ops || []).length, applied: n, missed, duplicated };   // partly applied still counts: the panel says what it missed
  }

  // arrange_canvas / group_canvas_nodes / auto_group_canvas: groups drawn, renamed
  // and recoloured, then the nodes laid out in flow order with every group one
  // rectangle. One undo step. Geometry is agent_layout.js's flowArrange.
  _layoutCanvas(ev) {
    const graph = this._targetGraph();
    if (!graph) return { ok: false, missed: ["no workflow is open on this page"] };
    const nodeOf = (id) => (graph.getNodeById ? graph.getNodeById(Number(id))
      : (graph._nodes || []).find((n) => n && String(n.id) === String(id)));
    const live = (n) => n && isXY(n.pos) && isXY(n.size);
    const txt = (t) => String(t || "").trim();
    const changed = typeof graph.beforeChange === "function" && typeof graph.afterChange === "function";
    if (changed) { try { graph.beforeChange(); } catch (_) {} }
    const said = [];
    const missed = [];
    try {
      const all = (graph._nodes || []).filter(live);
      const centre = (n) => [n.pos[0] + n.size[0] / 2, n.pos[1] + n.size[1] / 2 - GAPS.title_bar / 2];
      const inside = (n, r) => { const [x, y] = centre(n); return x >= r[0] && x <= r[0] + r[2] && y >= r[1] && y <= r[1] + r[3]; };
      const area = (r) => r[2] * r[3];
      // Who is in which group now: by position, as a person reads it.
      const members = new Map();
      for (const g of this._groupsOf(graph)) {
        const r = this._groupRect(g);
        members.set(g, new Set(all.filter((n) => inside(n, r))));
      }
      const claim = (g, set) => {
        for (const [other, m] of members) if (other !== g) for (const n of set) m.delete(n);
        members.set(g, set);
      };

      // The groups asked for: renamed, resized, or new.
      const touched = new Set();
      for (const spec of ev.groups || []) {
        const nodes = (spec.node_ids || []).map(nodeOf).filter(live);
        const groups = this._groupsOf(graph);
        let g = null;
        if (spec.rename_from) g = groups.find((t) => txt(t.title) === txt(spec.rename_from));
        if (!g) g = groups.find((t) => txt(t.title) === txt(spec.title) && !touched.has(t));
        if (spec.rename_from && !g) { missed.push(`no group called "${spec.rename_from}"`); continue; }
        if (!g && !nodes.length) { missed.push(`"${spec.title}": none of its nodes are on the canvas`); continue; }
        if (!g) {
          g = this._addGroup(graph, spec.title, groupBox(nodes.map((n) => this._rectOf(n))),
                             spec.color || GROUP_COLOR);
          said.push(`drew **${spec.title}**`);
        } else {
          const was = txt(g.title);
          g.title = spec.title;
          if (spec.color) g.color = spec.color;
          said.push(was === spec.title ? `updated **${spec.title}**` : `renamed **${was}** to **${spec.title}**`);
        }
        touched.add(g);
        claim(g, new Set(nodes.length ? nodes : (members.get(g) || [])));
      }

      // Which nodes to lay out.
      const a = ev.arrange;
      let targets = null;
      if (a) {
        if (a.only_groups) targets = new Set([...touched].flatMap((g) => [...(members.get(g) || [])]));
        else if (a.node_ids && a.node_ids.length) {
          targets = new Set(a.node_ids.map(nodeOf).filter(live));
          for (const m of members.values()) if ([...m].some((n) => targets.has(n))) m.forEach((n) => targets.add(n));
        } else targets = new Set(all);
      }
      if (targets && targets.size) {
        const keyOf = new Map();
        const groupKeys = [...members.keys()];
        for (const n of targets) {
          let best = null;
          groupKeys.forEach((g, i) => {
            if (members.get(g).has(n) && (best === null || area(this._groupRect(g)) < area(this._groupRect(groupKeys[best])))) best = i;
          });
          keyOf.set(n, best);
        }
        const items = [...targets].map((n) => ({ id: String(n.id), size: [n.size[0], n.size[1]],
          group: keyOf.get(n), x: n.pos[0], y: n.pos[1] }));
        const ids = new Set(items.map((i) => i.id));
        const edges = [];
        for (const n of targets) {
          for (const inp of n.inputs || []) {
            const link = inp && inp.link != null && graph.links
              ? (typeof graph.links.get === "function" ? graph.links.get(inp.link) : graph.links[inp.link]) : null;
            if (link && ids.has(String(link.origin_id))) edges.push([String(link.origin_id), String(n.id)]);
          }
        }
        const rects = [...targets].map((n) => this._rectOf(n));
        const b0 = boundsOf(rects);
        let origin = [b0[0], b0[1]];
        let res = flowArrange(items, edges, origin, GAPS);
        // Leaving a part of the graph alone: what is left must not be run over.
        const used = new Set([...keyOf.values()].filter((v) => v !== null).map((v) => groupKeys[v]));
        const others = all.filter((n) => !targets.has(n)).map((n) => this._rectOf(n))
          .concat(this._groupsOf(graph).filter((g) => !used.has(g)).map((g) => this._groupRect(g)));
        if (others.some((r) => overlaps(res.bounds, r))) {
          origin = blockOrigin(others, origin);
          res = flowArrange(items, edges, origin, GAPS);
        }
        for (const n of targets) {
          const p = res.positions[String(n.id)];
          if (p) n.pos = [p[0], p[1]];
        }
        for (const [key, box] of Object.entries(res.boxes)) this._setGroupBox(groupKeys[Number(key)], box);
        said.push(`arranged ${targets.size} node${targets.size === 1 ? "" : "s"} left to right`);
      } else if (touched.size) {
        // Groups only: draw each round what it holds, nodes stay where they are.
        for (const g of touched) {
          const fit = groupBox([...(members.get(g) || [])].filter(live).map((n) => this._rectOf(n)));
          if (fit) this._setGroupBox(g, fit);
        }
      }
    } finally {
      if (changed) { try { graph.afterChange(); } catch (_) {} }
    }
    graph.setDirtyCanvas(true, true);
    const why = ev.reason ? ` — ${ev.reason}` : "";
    this._sys("🧭 Canvas layout" + why + ": " + (said.join("; ") || "nothing to change")
      + (missed.length ? `. ⚠️ Skipped: ${missed.join("; ")}` : "") + ". **Ctrl+Z** undoes it.");
    // Nothing done and something skipped: it did not land.
    return { ok: !(missed.length && !said.length), applied: said.length, missed };
  }

  // ── where the agent's additions go (geometry in agent_layout.js) ──────────
  // A node's rectangle including its title bar, which LiteGraph draws above pos.
  _rectOf(n) { return [n.pos[0], n.pos[1] - GAPS.title_bar, n.size[0], n.size[1] + GAPS.title_bar]; }
  _groupsOf(graph) { return (graph && (graph._groups || graph.groups)) || []; }
  _groupRect(g) {
    const b = g._bounding || g.bounding;
    if (b && b.length >= 4) return [b[0], b[1], b[2], b[3]];
    return [g.pos[0], g.pos[1], g.size[0], g.size[1]];
  }
  // Everything on the graph as rectangles, except the nodes in `skip`.
  _contentRects(graph, skip) {
    const nodes = ((graph && graph._nodes) || [])
      .filter((n) => n && !(skip && skip.has(n)) && isXY(n.pos) && isXY(n.size))
      .map((n) => this._rectOf(n));
    return nodes.concat(this._groupsOf(graph).map((g) => this._groupRect(g)));
  }
  _addGroup(graph, title, box, color) {
    const LG = window.LiteGraph;
    const group = new LG.LGraphGroup(title);
    graph.add(group);
    const data = typeof group.serialize === "function" ? group.serialize() : {};
    group.configure({ ...data, title, bounding: [box[0], box[1], box[2], box[3]], color, font_size: 24 });
    return group;
  }
  // The names the agent gave its own groups ("Upscale", "Face fix") are kept in
  // the graph (saved with it), so the panel still knows those groups as its own
  // - to tidy or remove - where agent_N says so by its title alone.
  _agentGroupNames(graph) {
    const x = graph && graph.extra;
    return x && Array.isArray(x.agentY_groups) ? x.agentY_groups : [];
  }
  _markAgentGroup(graph, title) {
    const t = String(title || "").trim();
    if (!graph || !t || isAgentGroup(t, [])) return;
    try {
      graph.extra = graph.extra || {};
      const list = Array.isArray(graph.extra.agentY_groups) ? graph.extra.agentY_groups : [];
      if (!list.includes(t)) list.push(t);
      graph.extra.agentY_groups = list;
    } catch (_) {}
  }
  _setGroupBox(group, box) {
    const data = typeof group.serialize === "function" ? group.serialize() : {};
    group.configure({ ...data, bounding: [box[0], box[1], box[2], box[3]] });
  }

  // A node that loads media and nothing else (agent_layout.js isMediaSourceShape).
  _isMediaSource(n) {
    if (!n) return false;
    return isMediaSourceShape(n.type || n.comfyClass,
      (n.outputs || []).map((o) => o && o.type),
      (n.inputs || []).some((i) => i && i.link != null),
      (n.widgets || []).map((w) => w && w.value));
  }
  _linkOf(graph, id) {
    if (id == null || !graph || !graph.links) return null;
    return typeof graph.links.get === "function" ? graph.links.get(id) : graph.links[id];
  }

  // The new nodes of one edit (not the ones that replaced a node in its place):
  // laid out together in columns from the node they hang off, at the canvas's
  // own sizes, where nothing is - never over a node or a group, and never moving
  // anything that was there. Geometry: agent_layout.js chainItems / chainOrigin /
  // layoutBlock.
  //
  // The node they hang off is their source: the media source a wire comes from,
  // else any node of the graph that feeds them, else the node named `near`.
  // * A copy the host made (the source is in use) is already among them - the
  //   block's first column - and goes with them into free space.
  // * A media source that stands alone (nothing but these reads it): wired as it
  //   is when the block fits right beside it; when it does not (other nodes, a
  //   group around it, the outputs grid) it is copied into free space with them,
  //   if copies are on (Settings > Canvas) and the host can be told the new id.
  // A block of two or more nodes gets a group of its own - the name the agent
  // gave (ev.group_name, one or two words) or agent_N - like an
  // inserted workflow. Returns {group, duplicated: [{of, id, wires}]}.
  _placeChain(graph, ev, fresh, byId, made) {
    const mine = new Set(fresh);
    for (const n of fresh) { try { n.setSize(standardSize(n)); } catch (_) {} }
    const feedsOf = (n) => (n.inputs || []).map((inp, slot) => {
      const l = inp && inp.link != null ? this._linkOf(graph, inp.link) : null;
      const from = l ? byId(l.origin_id) : null;
      return from ? { from, to: n, slot, output: l.origin_slot | 0 } : null;
    }).filter(Boolean);
    const copies = new Map();     // a copy the host made -> its original
    for (const op of ev.ops || []) {
      if (op.op !== "add" || op.duplicate_of == null) continue;
      const n = made[String(op.node_id)];
      const o = byId(op.duplicate_of);
      if (n && o && fresh.includes(n)) copies.set(n, o);
    }
    const outside = fresh.flatMap(feedsOf).filter((f) => !mine.has(f.from));
    const feedsOld = fresh.some((n) => (n.outputs || []).some((o) => ((o && o.links) || []).some((id) => {
      const l = this._linkOf(graph, id);
      const t = l ? byId(l.target_id) : null;
      return t && !mine.has(t);
    })));
    let source = copies.size ? [...copies.values()][0] : null;
    if (!source) {
      const media = outside.find((f) => this._isMediaSource(f.from));
      source = (media || outside[0] || {}).from || null;
    }
    if (!source) {
      const op = (ev.ops || []).find((o) => o.op === "add" && o.near != null);
      source = op ? byId(op.near) : null;
    }

    const obstacles = () => {
      const rects = this._contentRects(graph, mine);
      const out = this._outputsGroup(graph);
      // The outputs grid as it will grow, not only as drawn: the next result goes there.
      if (out) rects.push(outputsReach(this._groupRect(out)));
      return rects;
    };
    const lay = (origin) => {
      const ids = new Set(fresh.map((n) => String(n.id)));
      const edges = fresh.flatMap(feedsOf).filter((f) => ids.has(String(f.from.id)))
        .map((f) => [String(f.from.id), String(f.to.id)]);
      const items = chainItems(fresh.map((n) => ({ id: String(n.id), size: [n.size[0], n.size[1]] })), edges);
      return layoutBlock(items, origin);
    };
    const anchor = source && isXY(source.pos) && isXY(source.size) ? this._rectOf(source) : null;
    let laid = lay([0, 0]);
    let spot = chainOrigin([laid.bounds[2], laid.bounds[3]], anchor, obstacles(), this._viewCorner());

    const duplicated = [];
    const bare = source && !copies.size && !feedsOld && this._isMediaSource(source)
      && (source.outputs || []).every((o) => ((o && o.links) || []).every((id) => {
        const l = this._linkOf(graph, id);
        return l && mine.has(byId(l.target_id));
      }));
    if (bare && spot.where !== "right" && ev.duplicate_sources !== false && ev.patch_id) {
      const copy = this._copySource(graph, source, outside.filter((f) => f.from === source));
      if (copy) {
        fresh.unshift(copy.node);
        mine.add(copy.node);
        duplicated.push({ of: copy.of, id: copy.id, wires: copy.wires });
        laid = lay([0, 0]);
        spot = chainOrigin([laid.bounds[2], laid.bounds[3]], anchor, obstacles(), this._viewCorner());
      }
    }
    laid = lay(spot.origin);
    for (const n of fresh) {
      const p = laid.positions[String(n.id)];
      if (p) n.pos = [p[0], p[1]];
    }
    let group = null;
    if (fresh.length >= 2 && laid.bounds && window.LiteGraph && window.LiteGraph.LGraphGroup) {
      group = groupNameFor(this._groupsOf(graph).map((g) => g.title), ev.group_name, "agent");
      this._addGroup(graph, group, laid.bounds, GROUP_COLOR);
      this._markAgentGroup(graph, group);
    }
    return { group, duplicated };
  }

  // A copy of media source `src` for the new nodes in `feeds` (their wires from
  // it move to the copy). The original keeps everything it had.
  _copySource(graph, src, feeds) {
    let dup = null;
    try { dup = typeof src.clone === "function" ? src.clone() : null; } catch (_) { dup = null; }
    if (!dup) {
      try { dup = window.LiteGraph.createNode(src.type); } catch (_) { dup = null; }
      if (!dup) return null;
      for (const w of src.widgets || []) {
        const t = (dup.widgets || []).find((x) => x && x.name === w.name);
        if (t && w.value !== undefined && typeof w.value !== "object") t.value = w.value;
      }
    }
    if (dup.properties) delete dup.properties.agentY_output;
    graph.add(dup);
    markAgentDrop(dup);
    try { dup.setSize(standardSize(dup)); } catch (_) {}
    const wires = [];
    for (const f of feeds) {
      try {
        const name = f.to.inputs[f.slot] && f.to.inputs[f.slot].name;
        if (dup.connect(f.output, f.to, f.slot)) wires.push([String(f.to.id), String(name), f.output]);
      } catch (_) {}
    }
    if (!wires.length) { try { graph.remove(dup); } catch (_) {} return null; }
    return { node: dup, of: String(src.id), id: String(dup.id), wires };
  }

  // An inserted workflow: its nodes at the canvas's own sizes, in the columns
  // and rows the host worked out, below everything else, with a group around
  // them. Returns the group's name.
  _layoutBlock(block, made) {
    const graph = this._targetGraph();
    const items = [], mine = new Set();
    for (const [id, slot] of Object.entries(block.slots || {})) {
      const node = made[String(id)];
      if (!node || !Array.isArray(slot)) continue;
      try { node.setSize(standardSize(node)); } catch (_) {}
      mine.add(node);
      items.push({ id: String(id), size: [node.size[0], node.size[1]],
                   band: slot[0], col: slot[1], row: slot[2] });
    }
    if (!items.length) return null;
    const origin = blockOrigin(this._contentRects(graph, mine), this._viewCorner());
    const { positions, bounds } = layoutBlock(items, origin, block.gaps);
    for (const item of items) {
      const p = positions[item.id];
      if (p) made[item.id].pos = [p[0], p[1]];
    }
    if (!bounds) return null;
    const name = groupNameFor(this._groupsOf(graph).map((g) => g.title), block.name, block.prefix || "agent");
    const group = this._addGroup(graph, name, bounds, GROUP_COLOR);
    this._markAgentGroup(graph, name);
    // A large workflow built for a hook stage is folded into one subgraph node,
    // so the pipeline stays readable. Not yet: a loop round or a retry changes
    // values on these nodes by id for the rest of the turn (see _foldPending).
    if (block.stage && block.stage.collapse) {
      (this._pendingFolds = this._pendingFolds || []).push(
        { graph, nodes: [...mine], name: block.stage.name, origin, group });
      return `${name} (folded into a subgraph when the run ends)`;
    }
    return name;
  }

  _foldPending() {
    const pending = this._pendingFolds || [];
    this._pendingFolds = [];
    for (const f of pending) {
      const alive = f.nodes.filter((n) => n && n.graph === f.graph);
      const node = this._foldIntoSubgraph(f.graph, alive, f.name, f.origin);
      if (!node) continue;
      const box = groupBox([this._rectOf(node)]);
      if (box && f.group) { try { this._setGroupBox(f.group, box); } catch (_) {} }
      f.graph.setDirtyCanvas(true, true);
    }
  }

  // Turn `nodes` into one subgraph node titled `title`. Returns that node, or
  // null when this ComfyUI cannot do it (the nodes then simply stay as they are).
  _foldIntoSubgraph(graph, nodes, title, origin) {
    try {
      if (typeof graph.convertToSubgraph !== "function" || nodes.length < 2) return null;
      const made = graph.convertToSubgraph(new Set(nodes));
      const node = made && made.node;
      if (!node) return null;
      if (title) {
        node.title = String(title);
        if (made.subgraph) made.subgraph.name = String(title);
      }
      if (isXY(origin)) node.pos = [origin[0], origin[1] + GAPS.title_bar];
      return node;
    } catch (err) {
      console.warn("[agentY] could not fold the workflow into a subgraph:", err);
      return null;
    }
  }

  // Where a running loop stands, shown in its break node's title.
  _flowState(ev) {
    const graph = this._targetGraph();
    const node = graph && graph.getNodeById ? graph.getNodeById(Number(ev.node_id)) : null;
    if (!node) return;
    node.agentYFlowState = { state: ev.state, round: ev.round, max_rounds: ev.max_rounds,
                             forward: ev.forward || [] };
    node.title = flowTitle(node.title, node.agentYFlowState);
    graph.setDirtyCanvas(true, true);
  }

  // After nodes were removed: delete the agent's groups that are now empty, and
  // draw the others round what they still hold. Returns the titles removed. Only
  // groups the agent made (agent_N, "agent outputs", names it gave) - never one
  // the user drew.
  _tidyAgentGroups(graph) {
    const removed = [];
    const nodes = ((graph && graph._nodes) || []).filter((n) => n && isXY(n.pos) && isXY(n.size));
    const named = this._agentGroupNames(graph);
    for (const group of [...this._groupsOf(graph)]) {
      if (!isAgentGroup(group.title, named)) continue;
      const box = this._groupRect(group);
      const inside = nodes.filter((n) => overlaps(this._rectOf(n), box));
      if (!inside.length) {
        try { graph.remove(group); removed.push(String(group.title).trim()); } catch (_) {}
        continue;
      }
      if (String(group.title).trim() === OUTPUTS_TITLE) { this._fitOutputsGroup(graph); continue; }
      const fit = groupBox(inside.map((n) => this._rectOf(n)));
      if (fit) this._setGroupBox(group, fit);
    }
    // A name whose group is gone is forgotten: a group the user later draws
    // under that name is theirs.
    if (removed.length && named.length) {
      const left = new Set(this._groupsOf(graph).map((g) => String(g.title || "").trim()));
      try { graph.extra.agentY_groups = named.filter((t) => left.has(t)); } catch (_) {}
    }
    return removed;
  }

  _outputsGroup(graph) {
    return this._groupsOf(graph).find((g) => String(g.title || "").trim() === OUTPUTS_TITLE) || null;
  }
  // The results sitting in the outputs group now. A result the user dragged out
  // of it is theirs to place and no longer counts.
  _outputNodes(graph, group) {
    // Its grid, not just the box as drawn: the newest result sits in a cell the
    // box has not been stretched over yet.
    const box = outputsReach(this._groupRect(group));
    return ((graph && graph._nodes) || []).filter((n) => n && n.properties
      && n.properties.agentY_output && isXY(n.pos) && isXY(n.size) && overlaps(this._rectOf(n), box));
  }
  // Put a result node into the "agent outputs" group, making the group on first
  // use (right of everything, level with its top), and grow the group to hold it.
  _placeOutput(node) {
    const graph = this._targetGraph();
    if (!graph || !window.LiteGraph || !window.LiteGraph.LGraphGroup) return false;
    let group = this._outputsGroup(graph);
    if (!group) {
      const at = outputsOrigin(this._contentRects(graph, new Set([node])), this._viewCorner());
      group = this._addGroup(graph, OUTPUTS_TITLE,
        [at[0], at[1], OUTPUT_CELL[0] + 2 * GAPS.pad,
         OUTPUT_CELL[1] + GAPS.title_bar + 2 * GAPS.pad + GAPS.group_title], OUTPUTS_COLOR);
    }
    const box = this._groupRect(group);
    const taken = this._outputNodes(graph, group).filter((n) => n !== node).map((n) => this._rectOf(n));
    const pos = outputSlot([box[0], box[1]], taken);
    node.properties = node.properties || {};
    node.properties.agentY_output = true;
    node.pos = [pos[0], pos[1]];
    this._fitOutputsGroup(graph);
    // A loader grows once its preview has loaded; fit the group again then.
    for (const wait of [1500, 5000]) setTimeout(() => this._fitOutputsGroup(graph), wait);
    return true;
  }
  // Resize the outputs group to hold what is in it. It only ever grows from its
  // own top-left corner, so it does not creep over what is beside it.
  _fitOutputsGroup(graph) {
    try {
      const group = this._outputsGroup(graph);
      if (!group) return;
      const nodes = this._outputNodes(graph, group);
      if (!nodes.length) return;
      const now = this._groupRect(group);
      // Each result counts as at least its whole grid cell. A loader draws its
      // preview below what node.size reports (the preview is a widget that is
      // laid out after the node is), so a box fitted to node.size ends halfway
      // down the pictures it is supposed to hold.
      const need = groupBox(nodes.map((n) => {
        const r = this._rectOf(n);
        return [r[0], r[1], Math.max(r[2], OUTPUT_CELL[0]), Math.max(r[3], OUTPUT_CELL[1] + GAPS.title_bar)];
      }));
      const right = Math.max(need[0] + need[2], now[0] + OUTPUT_CELL[0] + 2 * GAPS.pad);
      const bottom = need[1] + need[3];
      this._setGroupBox(group, [now[0], now[1], right - now[0], bottom - now[1]]);
      graph.setDirtyCanvas(true, true);
    } catch (_) {}
  }

  // Bypass, mute or re-enable nodes (set_canvas_node_mode). LiteGraph's own
  // modes: 0 runs, 2 never runs (mute), 4 is bypassed.
  _setNodeMode(ev) {
    const graph = this._targetGraph();
    if (!graph) return;
    const value = { active: 0, mute: 2, bypass: 4 }[ev.mode];
    if (value === undefined) return;
    const done = [], missing = [];
    const changed = typeof graph.beforeChange === "function"
      && typeof graph.afterChange === "function";
    if (changed) { try { graph.beforeChange(); } catch (_) {} }
    try {
      for (const id of (ev.node_ids || []).map(String)) {
        const node = (graph.getNodeById && graph.getNodeById(Number(id)))
          || (graph._nodes || []).find((n) => n && String(n.id) === id);
        if (!node) { missing.push("#" + id); continue; }
        node.mode = value;
        done.push(`#${id} ${node.title || node.type || ""}`.trim());
      }
    } finally {
      if (changed) { try { graph.afterChange(); } catch (_) {} }
    }
    graph.setDirtyCanvas(true, true);
    const word = { active: "Re-enabled", mute: "Muted", bypass: "Bypassed" }[ev.mode];
    const why = ev.reason ? ` — ${ev.reason}` : "";
    this._sys("🔧 " + word + why + ": " + (done.join(", ") || "nothing")
      + (missing.length ? `. ⚠️ Not on this graph: ${missing.join(", ")}` : ".")
      + " **Ctrl+Z** undoes it.");
  }

  _deleteNodes(ev) {
    const graph = this._targetGraph();
    if (!graph) return;
    const ids = (ev.node_ids || []).map(String);
    const gone = [];
    const changed = typeof graph.beforeChange === "function"
      && typeof graph.afterChange === "function";
    if (changed) { try { graph.beforeChange(); } catch (_) {} }
    try {
      for (const id of ids) {
        const node = graph.getNodeById
          ? graph.getNodeById(Number(id))
          : (graph._nodes || []).find((n) => n && String(n.id) === id);
        if (!node) continue;
        gone.push(`#${id} ${node.title || node.type || ""}`.trim());
        // remove() takes the node's links with it; litegraph owns that bookkeeping
        // and doing it by hand is how you end up with links pointing at nothing.
        try { graph.remove(node); } catch (_) {}
      }
    } finally {
      if (changed) { try { graph.afterChange(); } catch (_) {} }
    }
    // The agent's own groups go with their nodes: a box named agent_2 around
    // nothing is litter. One that still holds something is drawn round what is left.
    let emptied = [];
    try { emptied = this._tidyAgentGroups(graph); } catch (_) {}
    graph.setDirtyCanvas(true, true);   // the dispatch already said where this landed
    if (!gone.length) {
      this._sys("⚠️ Nothing to delete — those nodes are no longer on the graph.");
      return;
    }
    const why = ev.reason ? ` — ${ev.reason}` : "";
    this._sys(`🗑️ Removed ${gone.length} node${gone.length === 1 ? "" : "s"}: `
      + `${gone.join(", ")}${why}`
      + (emptied.length ? `, and the empty group${emptied.length === 1 ? "" : "s"} ${emptied.join(", ")}` : "")
      + ". **Ctrl+Z** puts them back.");
  }

  // The halt is over — the user continued or stopped. The collector node stays
  // exactly where it is: it is the record of what that stage ran with, and
  // deleting it would take the evidence away the moment it became history.
  // A review hook that follows a WRITTEN stage: there are no files to collect,
  // so nothing goes onto the canvas - the text is in the chat, and the stop is
  // the same stop (the action bar offers Continue / Stop).
  _reviewText(ev) {
    window.agentYReviewHalted = true;
    try {
      window.dispatchEvent(new CustomEvent("agentY:review", { detail: { halted: true } }));
    } catch (_) {}
    this._sys(`⏸️ **Stopped for review** at hook #${ev.hook_node_id} — read the text `
      + "above, then say **continue**, or say what to change.");
  }

  _reviewReleased(ev) {
    window.agentYReviewHalted = false;
    try {
      window.dispatchEvent(new CustomEvent("agentY:review", { detail: { halted: false } }));
    } catch (_) {}
    this._sys(String(ev.answer) === "stop"
      ? "🛑 Run stopped at the review — nothing further was queued."
      : ev.text ? "▶️ Continuing with the text as it stands."
        : "▶️ Continuing with what the collector holds.");
  }

  // Place the agent's written answer to a TEXT hook onto the canvas as an
  // "agentY text" node (a wireable STRING value), then wire its output wherever
  // the hook's own output went — so downstream nodes / the next hook stage
  // consume the string on a normal run. The hook node itself is left in place.
  _placeCanvasText(ev) {
    // Switched off in settings (Canvas -> "Place text answers on the canvas").
    // Only an explicit false counts: a host older than this setting sends no
    // `place` field at all, and its behaviour was to place — testing the field
    // for falsiness would have made every upgrade stop placing text nodes
    // without saying so.
    //
    // Nothing is lost by not placing one. The answer is already in the chat, and
    // the hook is wired and injected either way — but the injection is the part
    // you cannot see, so that is the part worth a line.
    if (ev.place === false) {
      this._sys("📝 Wrote the answer into the graph — the hook stays wired and the "
        + "value is injected at run time. No **agentY text** node was placed "
        + "(_Canvas → place text nodes on canvas_ is off).");
      return;
    }
    const LG = window.LiteGraph;
    const graph = this._targetGraph();
    const text = String(ev.text || "");
    if (!LG || !LG.registered_node_types || !LG.registered_node_types["AgentYText"]) {
      this._sys("⚠️ Wrote the answer, but this ComfyUI has no **agentY text** node registered — "
        + "`git pull` the agentY-comfyuiConnect extension and reload to place it on the canvas.");
      return;
    }
    let node;
    try {
      node = LG.createNode("AgentYText");
      graph.add(node);
    } catch (e) {
      this._sys(`⚠️ Could not add agentY text node: ${e}`);
      return;
    }
    const w = (node.widgets || []).find((x) => x && x.name === "text");
    if (w) {
      w.value = text;
      try { if (w.callback) w.callback(text, app.canvas, node); } catch (_) {}
    }
    // Beside the hook it answers when that's still on the canvas, otherwise
    // beside the rest of the graph — the same rule generated media follows, so a
    // text node never lands off in empty space away from the workflow.
    const hid = Number(ev.hook_node_id);
    const hook = (graph.getNodeById && graph.getNodeById(hid))
      || (graph._nodes || []).find((n) => n && String(n.id) === String(ev.hook_node_id));
    markAgentDrop(node);
    node.pos = this._dropPos(hook || null, node);
    node.title = "agentY text";
    // The hook is ALWAYS left wired exactly as the user drew it, and this node is
    // placed UNCONNECTED as a readable reference — the server injects the value
    // into the base graph at run time, so nothing on the canvas is rewired.
    //
    // `freeze` used to take over the hook's downstream consumers here, rewiring
    // every input the hook fed to point at this node instead. That destroyed the
    // thing the user drew: the hook chain is the graph's readable statement of
    // what happens, and a switch about keeping a RESULT has no business rewriting
    // it. Keeping the result is what that switch does now (see hook_cache), and
    // the server sends keep_live true for every text placement.
    graph.setDirtyCanvas(true, true);
    this._sys(
      "🧩 Placed an **agentY text** node with the answer on the canvas as a reference "
      + "(hook left live — the value is injected into the graph at run time)."
    );
  }

  // ── the stages of a hook pipeline ────────────────────────────────────────────
  // Hooks, loop nodes and review nodes: everything the execution wire runs
  // through. The host reads them together.
  _hookNodes() {
    const graph = app.graph;
    if (!graph || !graph._nodes) return [];
    return graph._nodes.filter((n) => isExecNode(n));
  }

  // Follow every "anchor" input link back to the node(s) feeding this hook. The
  // anchor input auto-grows (anchor, anchor0, anchor1, …), so a hook may gather
  // several inputs; returns, in slot order, the origin node plus the source
  // output slot, its declared TYPE, and the target input name so the exact wiring
  // (which output feeds which input) survives into the baked subgraph chain.
  // The type is what tells the agent side whether the wire carries a renderable
  // tensor (IMAGE/MASK/LATENT/VIDEO) it must materialise to a file before the
  // agent can see it — a mid-graph node names no file anywhere in its widgets.
  // An `agentY add tag` node is an annotation ON a wire, not a node anyone means
  // to anchor: it names the reference it carries and says what it is FOR. Resolve
  // past it to the node the user thinks they wired, keeping the tag and the text.
  // Doing it here rather than per-consumer is what keeps the QA references and the
  // hook block all seeing the LoadImage instead of the annotation.
  _throughRefNotes(node, slot) {
    const graph = app.graph;
    const isNote = (n) =>
      !!n && (n.type === "AgentYRefNote" || n.comfyClass === "AgentYRefNote");
    let role = "";
    let tag = "";
    for (let hop = 0; hop < 4 && isNote(node); hop++) {
      const w = this._widgetSnapshot(node);
      role = role || String(w.role || "").trim();
      // The tag is what a directive says (`#hero_face`), so the anchor has to
      // carry it too — otherwise the agent reads the word and has nothing on the
      // graph to attach it to.
      tag = tag || normaliseTag(w.tag);
      const inp = (node.inputs || []).find((i) => i && i.name === "input");
      const link = inp && inp.link != null && graph.links ? graph.links[inp.link] : null;
      const src = link && graph.getNodeById ? graph.getNodeById(link.origin_id) : null;
      if (!src) break;          // an unwired note: report the note, with its text
      node = src;
      slot = link.origin_slot | 0;
    }
    return { node, slot, role, tag };
  }

  // `prefix` is the auto-growing input's base name: "anchor" on a hook, and
  // "reference" on a qa briefing node, which grows the same way and is read the
  // same way.
  _anchorsFor(hookNode, prefix = "anchor") {
    const graph = app.graph;
    if (!graph) return [];
    const out = [];
    // Double-escaped on purpose: this is a template literal, so `\d` here would
    // reach the RegExp as a bare `d` and the pattern would match "referenced".
    const slotName = new RegExp(`(?:^|\\.)${prefix}\\d*$`);
    for (const inp of hookNode.inputs || []) {
      if (!inp || inp.link == null) continue;
      // V3 Autogrow names the slots "anchors.anchor0", "anchors.anchor1", …; older
      // builds used a bare "anchor"/"anchor0". Match the trailing anchorN either
      // way (the "anchors." group prefix must not defeat detection) — otherwise the
      // whole anchor link, and every hook→hook chain link, is silently dropped.
      if (!slotName.test(String(inp.name || ""))) continue;
      const link = graph.links ? graph.links[inp.link] : null;
      if (!link) continue;
      const origin = graph.getNodeById ? graph.getNodeById(link.origin_id) : null;
      if (!origin) continue;
      const { node, slot, role, tag } = this._throughRefNotes(origin, link.origin_slot | 0);
      // Prefer the link's own resolved type: a reroute (or any wildcard slot)
      // declares "*" on the node but the link carries the concrete type.
      //
      // EXCEPT when we hopped through an `agentY add tag`. Then this link starts
      // at the NOTE, and its type is the note's wildcard (COMFY_MATCHTYPE_V3) —
      // reporting that would say the anchor is an image whose type isn't IMAGE.
      // Downstream, splicing looks for the anchor matching a target's type, finds
      // none, and falls back to the first anchor wired to the hook — which is how
      // a prompt string ended up in a Seedream image input. A note is an
      // annotation on the wire; the type belongs to what it wraps.
      const ownType = String(((node.outputs || [])[slot] || {}).type || "");
      const outType = node === origin
        ? String(link.type || ownType || "")
        : String(ownType || link.type || "");
      out.push({ node, fromSlot: slot, outType, toName: String(inp.name), role, tag });
    }
    return out;
  }

  // Follow every link OUT of this hook's output(s) to the node input it feeds —
  // the producer's DESTINATION. A hook is an upstream producer: it consumes its
  // anchor inputs as context and produces value(s) for its `out`, which the user
  // wires into a real input (e.g. a KSampler's `seed`, a prompt node's `text`).
  // Recording the exact target (node id + input name + declared type) lets the
  // agent produce the right kind of value and fill/sweep the RIGHT input without
  // guessing "the connected node" from prose.
  _targetsFor(hookNode) {
    const graph = app.graph;
    if (!graph) return [];
    const out = [];
    const outputs = hookNode.outputs || [];
    for (let slot = 0; slot < outputs.length; slot++) {
      const o = outputs[slot];
      // The exec output is where the NEXT stage is, not where a value goes.
      if (!o || !Array.isArray(o.links) || isExecSlot(o)) continue;
      for (const lid of o.links) {
        const link = graph.links ? graph.links[lid] : null;
        if (!link) continue;
        const node = graph.getNodeById ? graph.getNodeById(link.target_id) : null;
        if (!node) continue;
        const tin = (node.inputs || [])[link.target_slot | 0] || {};
        out.push({
          node_id: String(node.id),
          type: String(node.type || node.comfyClass || ""),
          title: String(node.title || ""),
          to_input: String(tin.name || ""),
          to_input_type: String(tin.type || ""),
          from_output_slot: slot,
        });
      }
    }
    return out;
  }

  // Scalar widget values of a node (numbers/strings), for the [CANVAS HOOKS] block.
  _widgetSnapshot(node) {
    const out = {};
    for (const w of node.widgets || []) {
      if (w && w.name != null && w.value != null && typeof w.value !== "object")
        out[w.name] = w.value;
    }
    return out;
  }

  // Is this node part of the run? Bypass (Ctrl+B, mode 4) and mute (Ctrl+M,
  // mode 2) are the standard ComfyUI gestures for "not this one", and both are
  // honoured for every agentY node.
  _active(n) {
    return !!n && n.mode !== 4 && n.mode !== 2;
  }

  // What an `agentY review` node says, read off its widgets.
  _reviewSettings(n) {
    const w = this._widgetSnapshot(n);
    const technical = {
      aspect_ratio: String(w.aspect_ratio || "any"),
      resolution: String(w.resolution || "any"),
      sharpness: String(w.sharpness || "any"),
      grain: String(w.grain || "any"),
      no_clipping: !!w.no_clipping,
      no_black_frames: !!w.no_black_frames,
      no_stalled_motion: !!w.no_stalled_motion,
      likeness: String(w.likeness || "any"),
    };
    return {
      agent: isAgentReviewer(w.reviewer),
      notes: String(w.notes || "").trim(),
      retries: Number(w.retries || 0) | 0,
      technical,
      asked: Object.entries(technical).some(([, v]) => v !== "any" && v !== false),
    };
  }

  // Does this node count as a stage of the run? One that does not is transparent
  // on the execution wire: the stages either side of it are next to each other.
  //  • a hook counts when it has a directive - a blank one asks for nothing;
  //  • a loop node counts when it is active;
  //  • a human review always counts - it says everything by being there;
  //  • an agent review counts when it checks something. One with nothing set
  //    enforces nothing, and sending it would switch QA on for a graph whose
  //    author had not asked for it.
  _isStage(n) {
    if (!this._active(n)) return false;
    // A condition node is a real node too: only one drawn onto the execution
    // wire is a stage. Left alone it judges the picture wired into it, and
    // reporting it would turn a plain graph into a pipeline.
    if (flowPurpose(n) === "condition") return onExecWire(n);
    if (flowPurpose(n)) return true;
    if (isHookNode(n)) {
      const w = this._widgetSnapshot(n);
      return hookReaches(hostPurpose(w.purpose), w.directive);
    }
    if (isReviewNode(n)) {
      const s = this._reviewSettings(n);
      return !s.agent || !!s.notes || s.asked;
    }
    // An edit with nothing wired into it has nothing to cut.
    if (isEditNode(n)) return this._anchorsFor(n).length > 0;
    return false;
  }

  // The stages this node runs after, off the execution wire.
  _execPrev(n) {
    return execPredecessors(app.graph, n, (x) => this._isStage(x));
  }

  // The fields every stage carries, whatever kind of node it is: what it is
  // called, where its data goes and comes from, and where it sits in the order.
  _stageBase(hn) {
    const links = this._anchorsFor(hn);
    // (A condition node's outputs are a real node's, wire or no wire.)
    const isStageNode = (n) => isExecNode(n) && flowPurpose(n) !== "condition";
    // An anchor wired FROM another stage reads that stage's value (resolved at
    // run time), so it is recorded in prev_hook_id(s)/prev_links. An anchor from
    // a real node is material. With auto-grow a stage can carry several of each;
    // the singular fields keep the first, the plural ones carry them all.
    const realLinks = links.filter((l) => !isStageNode(l.node));
    const hookLinks = links.filter((l) => isStageNode(l.node));
    const first = realLinks[0] ? realLinks[0].node : null;
    // The data outputs only: the exec output is not something a stage produces.
    const outs = (hn.outputs || []).filter((o) => o && !isExecSlot(o));
    const execPrev = this._execPrev(hn);
    return {
      hook_node_id: String(hn.id),
      // What the node is CALLED on the canvas. Node ids are not visible without
      // going looking for them, so an agent that says "hook 30" is naming
      // something the user cannot see; the title is what they can point at.
      // Sent raw - deciding whether a title is distinguishing is the host's job.
      // Without the loop state a break node shows after its name.
      title: String(hn.title || "").split(FLOW_TITLE_SEP)[0].trim(),
      output_count: outs.length,
      outputs_wired: outs.filter((o) => o.links && o.links.length).length,
      // Where this stage's output is wired - the destination input(s).
      targets: this._targetsFor(hn),
      // ORDER. The stages this one runs after, as the execution wire is drawn.
      // `exec_wired` says whether the node is on the wire at all: with it, the
      // host takes order from the wire and from nothing else.
      exec_prev_ids: execPrev,
      via_hook_ids: execPrev,
      exec_wired: !!execSource(app.graph, hn)
        || (hn.outputs || []).some((o) => isExecSlot(o) && o.links && o.links.length),
      // DATA. The stages whose value this one reads.
      prev_hook_id: hookLinks.length ? String(hookLinks[0].node.id) : null,
      prev_hook_ids: hookLinks.map((l) => String(l.node.id)),
      prev_links: hookLinks.map((l) => ({
        from_hook_id: String(l.node.id),
        from_output_slot: l.fromSlot,
        to_input: l.toName,
      })),
      anchor_node_id: first ? String(first.id) : null,
      anchor_type: first ? String(first.type || first.comfyClass || "") : null,
      anchor_title: first ? String(first.title || "") : null,
      anchor_widgets: first ? this._widgetSnapshot(first) : {},
      anchors: realLinks.map((l) => this._anchorEntry(l)),
    };
  }

  _anchorEntry(l) {
    return {
      node_id: String(l.node.id),
      type: String(l.node.type || l.node.comfyClass || ""),
      title: String(l.node.title || ""),
      widgets: this._widgetSnapshot(l.node),
      from_output_slot: l.fromSlot,
      from_output_type: l.outType,
      to_input: String(l.toName || ""),
      // What an `agentY add tag` on this wire says the reference is FOR.
      role: String(l.role || ""),
      // And what it is CALLED - the name a directive uses as `#tag`.
      tag: String(l.tag || ""),
    };
  }

  // Every stage on the canvas, as the host reads them. Three kinds of node, one
  // shape: hooks (the work), loop nodes (what repeats) and review nodes (who
  // looks). The host calls them all hooks and tells them apart by `purpose`.
  _collectCanvasHooks() {
    const hooks = [];
    for (const hn of this._hookNodes()) {
      if (!this._isStage(hn)) continue;
      const w = this._widgetSnapshot(hn);
      const flow = flowPurpose(hn);
      const base = this._stageBase(hn);
      if (flow) {
        hooks.push({
          ...base,
          directive: "",
          purpose: flow,
          remember: false,
          // A loop break says when its loop is finished, how long it may take
          // and what leaves it.
          ...(flow === "loop_break" ? {
            condition: String(w.condition || "").trim(),
            max_rounds: Number(w.max_rounds) || 3,
            forward: String(w.forward || "best"),
          } : {}),
          // A condition node judges the loop it is in: its statements, the
          // decision model that answers them, and how sure it must be.
          ...(flow === "condition" ? {
            condition: String(w.condition || "").trim(),
            model: String(w.model || "clef-flash"),
            threshold: Number(w.threshold) || 0.5,
            batch: String(w.batch || ""),
          } : {}),
        });
      } else if (isReviewNode(hn)) {
        hooks.push(this._reviewEntry(hn, base));
      } else if (isEditNode(hn)) {
        hooks.push(this._editEntry(hn, base, w));
      } else {
        hooks.push({
          ...base,
          directive: String(w.directive || "").trim(),
          purpose: hostPurpose(w.purpose),
          // Keep what this hook produced and put it back next time, for as long
          // as nothing feeding it changes. Off is also the forget gesture. What
          // ON means is resolved by purpose on the host: a subgraph for
          // make_workflow, a memorized result for the other two.
          remember: w.remember === true || w.remember === "true",
        });
      }
    }
    return hooks;
  }

  // ── review nodes ─────────────────────────────────────────────────────────────
  // One node, two reviewers, and the host already has a word for each:
  //  • a person -> `human_review`, the stop. `notes` is the question put to them;
  //    what the stage produced is gathered into a collector wired into `anchor`.
  //  • the QA agent -> `qa`: prose in `directive`, the measured checks in
  //    `technical`, the stages it judges in `applies_to`, what to compare against
  //    in `anchors` (the `reference` inputs).
  // An `agentY edit` node: the shots are its anchors, like any stage's inputs;
  // what the cut should follow and what lies under it travel beside them, in the
  // same shape, so the host turns all three into files the same way.
  _editEntry(n, base, w) {
    const [width, height] = String(w.size || "1920x1080").split("x").map((v) => Number(v) || 0);
    return {
      ...base,
      directive: String(w.brief || "").trim(),
      purpose: "edit",
      remember: false,
      edit: {
        width: width || 1920, height: height || 1080,
        fps: Number(w.fps) || 24,
        length: Number(w.length) || 0,
        format: String(w.format || "mp4"),
      },
      reference: this._anchorsFor(n, "reference").map((l) => this._anchorEntry(l)),
      audio: this._anchorsFor(n, "audio").map((l) => this._anchorEntry(l)),
    };
  }

  _reviewEntry(n, base) {
    const s = this._reviewSettings(n);
    if (!s.agent) {
      return { ...base, directive: s.notes, purpose: "human_review", reviewer: "human",
               remember: false };
    }
    const { applies, judged } = this._judgeTargets(n);
    // On the execution wire it judges the stage before it - which is the whole
    // reason to put it there - as well as anything wired into `anchor`.
    for (const stage of this._execStages(n)) {
      if (!applies.includes(stage)) applies.push(stage);
    }
    return {
      ...base,
      directive: s.notes,
      purpose: "qa",
      reviewer: "agent",
      remember: false,
      technical: s.technical,
      retries: s.retries,
      // Which stages this judges. Empty = all of them.
      applies_to: applies,
      // Nodes wired into `anchor` that name files rather than a stage - a
      // collector, a loader, a path. Same shape as an anchor, so the host
      // resolves them to paths through the same code.
      judged,
      anchors: this._anchorsFor(n, "reference").map((l) => this._anchorEntry(l)),
    };
  }

  // The hooks a review on the execution wire judges: the nearest hook(s) up the
  // wire, through loop nodes and other reviews.
  _execStages(n) {
    return execPredecessors(app.graph, n, (x) => isHookNode(x) && this._isStage(x));
  }

  // The stage a judged node belongs to: the nearest `agentY hook` reachable from
  // it through the graph, in either direction.
  //
  // Wiring a hook's `out` into a review is the exact case and needs no search.
  // The rest is what makes the other wirings work: an IMAGE straight off a
  // sampler, a collector, a LoadImage. None of those IS a stage, but each sits
  // in one, and the hook nearest to it is the stage that produces it.
  //
  // Breadth-first so "nearest" means nearest, bounded because this runs on every
  // canvas capture and a graph can be large. Finding nothing is not a failure -
  // it is a graph with no hooks, where there is one stage and judging everything
  // is exactly right. Guessing wrong here would silently leave outputs unchecked,
  // so the fallback is always to widen rather than narrow.
  _stageFor(node, maxDepth = 12) {
    const graph = app.graph;
    if (!graph || !node) return null;
    if (isHookNode(node)) return String(node.id);
    const seen = new Set([String(node.id)]);
    let frontier = [node];
    for (let depth = 0; depth < maxDepth && frontier.length; depth++) {
      const next = [];
      for (const n of frontier) {
        for (const neighbour of this._neighbours(n)) {
          const id = String(neighbour.id);
          if (seen.has(id)) continue;
          seen.add(id);
          if (isHookNode(neighbour)) return id;
          // Do not route a search THROUGH another review: two reviews on one
          // branch would otherwise each adopt the other's stage.
          if (isReviewNode(neighbour)) continue;
          next.push(neighbour);
        }
      }
      frontier = next;
    }
    return null;
  }

  _neighbours(node) {
    const graph = app.graph;
    const out = [];
    if (!graph) return out;
    for (const inp of node.inputs || []) {
      // Data wires only: the execution wire joins every stage of a chain, and
      // following it would make "nearest stage" mean "any stage".
      if (!inp || inp.link == null || isExecSlot(inp)) continue;
      const link = graph.links ? graph.links[inp.link] : null;
      const origin = link && graph.getNodeById ? graph.getNodeById(link.origin_id) : null;
      if (origin) out.push(origin);
    }
    for (const o of node.outputs || []) {
      if (isExecSlot(o)) continue;
      for (const lid of (o && Array.isArray(o.links) ? o.links : [])) {
        const link = graph.links ? graph.links[lid] : null;
        const target = link && graph.getNodeById ? graph.getNodeById(link.target_id) : null;
        if (target) out.push(target);
      }
    }
    return out;
  }

  // What an agent review's `anchor` slots name: the stages to apply to, and the
  // judged nodes themselves (a collector or a loader names real files, which the
  // host resolves the same way it resolves a reference).
  _judgeTargets(node) {
    const applies = [];
    const judged = [];
    for (const l of this._anchorsFor(node, "anchor")) {
      const stage = this._stageFor(l.node);
      if (stage && !applies.includes(stage)) applies.push(stage);
      if (isHookNode(l.node)) continue;   // a stage, not a file
      judged.push({
        node_id: String(l.node.id),
        type: String(l.node.type || l.node.comfyClass || ""),
        widgets: this._widgetSnapshot(l.node),
        to_input: String(l.toName || ""),
        role: String(l.role || ""),
        tag: String(l.tag || ""),
      });
    }
    return { applies, judged };
  }

  // Capture the current graph as an API-format prompt (node-id keyed). Async in
  // recent ComfyUI (returns a promise); awaiting a plain object is also fine.
  //
  // The execution wire is taken out on the way: it is order, not data, and the
  // host works out what a run touches from the graph's data wires. Left in, it
  // would join every stage of a chain to every other and a run of one stage
  // would drag the rest of the canvas along.
  async _captureCanvasGraph() {
    try {
      const p = await app.graphToPrompt();
      const graph = p && p.output ? p.output : null;
      if (graph) {
        // The chat request carries only the API graph. Keep viewer settings
        // in node metadata so they never become executable inputs.
        const context = p.workflow?.extra?.imageViewerContext;
        const first = Object.values(graph).find(n => n?.inputs);
        if (context && first) first._meta = { ...first._meta, imageViewerContext: context };
        for (const node of Object.values(graph)) {
          if (node && node.inputs && EXEC_CLASSES.includes(String(node.class_type || ""))) {
            // `exec` on a stage; `execs.exec0`, `execs.exec1`, … on a join.
            for (const key of Object.keys(node.inputs)) {
              if (key === "exec" || key.startsWith("execs.")) delete node.inputs[key];
            }
          }
        }
      }
      return graph;
    } catch (e) {
      return null;
    }
  }

  // ── slash-command popup ──────────────────────────────────────────────────────
  _onInput() {
    this._autosize();
    const v = this.input.value;
    if (v === "/") this._showPop("");
    else if (v.startsWith("/") && !v.includes(" ")) this._showPop(v.slice(1));
    else this._hidePop();
  }
  _autosize() {
    const ta = this.input;
    ta.style.height = "auto";
    // scrollHeight is content + padding but EXCLUDES the border, while the field is
    // box-sizing:border-box — so assigning it straight leaves the box a border short
    // of what the text needs, and the browser grows it back, landing a couple of
    // pixels taller than the buttons next to it. Add the border back explicitly.
    const border = ta.offsetHeight - ta.clientHeight;
    ta.style.height = Math.min(ta.scrollHeight + border, 150) + "px";
  }
  _showPop(q) {
    this._filtered = this.commands.filter((c) => c.name.slice(1).startsWith(q));
    if (!this._filtered.length) return this._hidePop();
    this._popSel = 0;
    this._renderPop();
    this.pop.style.display = "block";
  }
  _renderPop() {
    this.pop.innerHTML = "";
    this._filtered.forEach((c, i) => {
      const item = el("div", { className: "ay-pop-item" + (i === this._popSel ? " sel" : "") }, [
        el("span", { className: "ay-pop-name", textContent: c.name }),
        el("span", { className: "ay-pop-desc", textContent: c.description }),
      ]);
      item.addEventListener("mousedown", (e) => { e.preventDefault(); this._pickCmd(c); });
      this.pop.append(item);
    });
  }
  _hidePop() { this.pop.style.display = "none"; }
  _pickCmd(c) {
    const needsArg = ["/switch_model", "/add_workflow", "/remove_workflow"].includes(c.name);
    this.input.value = c.name + (needsArg ? " " : "");
    this._hidePop();
    this.input.focus();
    if (!needsArg) { /* leave for the user to press Enter */ }
  }
  _onKeydown(e) {
    // Alt+Left/Right jumps a word (Ctrl+arrows the browser does itself).
    if (altWordJump(e, this.input)) return;
    const popOpen = this.pop.style.display === "block";
    // The command list takes plain keys only; a modified arrow stays the box's.
    if (popOpen && !(e.altKey || e.ctrlKey || e.metaKey)) {
      if (e.key === "ArrowDown") { e.preventDefault(); this._popSel = (this._popSel + 1) % this._filtered.length; this._renderPop(); return; }
      if (e.key === "ArrowUp") { e.preventDefault(); this._popSel = (this._popSel - 1 + this._filtered.length) % this._filtered.length; this._renderPop(); return; }
      if (e.key === "Tab" || (e.key === "Enter" && !e.shiftKey)) { e.preventDefault(); this._pickCmd(this._filtered[this._popSel]); return; }
      if (e.key === "Escape") { this._hidePop(); return; }
    }
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      // Ctrl/⌘+Enter during a turn: urgent — the agent drops the step it was about
      // to take and reads this first.
      if ((e.ctrlKey || e.metaKey) && this.streaming) this._urgentOnce = true;
      this.send();
    }
  }
}

// The per-conversation state of AgentChat (see _makeCtx). Each name reads and
// writes the context of the conversation being handled — the one whose event is
// running, else the one on screen — so the render code above can say
// `this.logEl` / `this.streaming` and mean the right conversation.
const CTX_FIELDS = ["threadId", "logEl", "streaming", "activeAsk", "streamThreadId",
  "curRequestId", "abortController", "_adoptedRun", "_streamToken", "_stopping",
  "_lastStreamAt", "curAssistant", "curStep", "_thinkStep", "_toolBlocks", "_consoleEl",
  "_runEl", "_workingEl", "_dotsEl", "_workingTimer", "_stick", "_freshAssistant",
  "_queue", "_turnGraph", "_saidOffscreen", "_saveTimer"];
for (const name of CTX_FIELDS) {
  Object.defineProperty(AgentChat.prototype, name, {
    configurable: true,
    get() { return this._ctx()[name]; },
    set(v) { this._ctx()[name] = v; },
  });
}

// ── register the sidebar tab ────────────────────────────────────────────────────
// One persistent AgentChat for the whole page. ComfyUI destroys and recreates the
// sidebar panel element on every tab switch; constructing a fresh AgentChat each
// time (the old behavior) orphaned any in-flight turn — its SSE stream kept writing
// to a discarded DOM, so messages "disappeared" when you looked away. Instead we
// keep a single instance and just re-parent its DOM into each new mount point.
let _AGENTY_CHAT = null;

// What the ComfyUI Image Viewer (ComfyUI-ImageViewer) calls to show this panel as a dock
// panel of its own (agent_panel_host.js). It exists from page load, before the
// sidebar tab has ever been opened, and builds the panel on first use.
window.agentYPanelHost = {
  version: 1,
  mountInto(elm, opts) {
    if (!_AGENTY_CHAT) _AGENTY_CHAT = new AgentChat();
    _AGENTY_CHAT.mountInto(elm, opts);
  },
  toSidebar(opts) { if (_AGENTY_CHAT) _AGENTY_CHAT.toSidebar(opts); },
  where() { return _AGENTY_CHAT ? _AGENTY_CHAT._where : "sidebar"; },
};

// Expose the conversation currently selected in the history dropdown so other
// panels (e.g. the Token Usage overview's "Current run" scope) can scope to it.
// Returns {id, title} or null when no thread is open (a fresh, unsaved chat).
window.agentYCurrentThread = () => {
  const c = _AGENTY_CHAT;
  if (!c || !c.threadId) return null;
  let title = "";
  try {
    const opt = c.threadSel && c.threadSel.querySelector(`option[value="${c.threadId}"]`);
    title = opt ? opt.textContent : "";
  } catch (_) {}
  return { id: c.threadId, title };
};

// Run the hooks on the current canvas without typing anything: used by the
// "Run agentY hooks" button in ComfyUI's top bar (see agent_run_hooks.js).
// Goes through the normal send() path on purpose — that is what captures the
// graph, the hooks, the selection and any staged canvas inputs, so the button
// and a typed "run this" reach the agent as exactly the same turn.
// `opts.dryRun` runs the same turn with the submission removed: every hook is
// answered and every graph is built, but nothing is handed to ComfyUI and each
// variant comes back as a stand-in path (see src/utils/dry_run.py agent-side).
// Returns a short status string; the caller surfaces it as a toast.
window.agentYRunHooks = (text, opts = {}) => {
  if (!_AGENTY_CHAT) _AGENTY_CHAT = new AgentChat();  // builds its DOM unmounted
  const chat = _AGENTY_CHAT;
  // Nothing to run: a hookless graph would still cost a full (paid) turn to be
  // told there is nothing to do, so say it here instead of sending.
  let hooks = [];
  try { hooks = chat._collectCanvasHooks(); } catch (_) {}
  if (!hooks.length) {
    return "No active agentY hooks on this graph — add an agentY hook node "
         + "(and give it a directive) to run one.";
  }
  // A turn waiting on an answer would take this text AS the answer, which is not
  // what a "run the hooks" button means. Send the user to the panel instead.
  if (chat.activeAsk) {
    return "agentY is waiting for an answer in the panel — reply there first.";
  }
  // Show the panel, so the run is visible rather than happening off-screen.
  try {
    const em = app.extensionManager;
    const store = (em && em.sidebarTab) || em;
    if (store && typeof store.toggleSidebarTab === "function") {
      if (store.activeSidebarTabId !== "agentY-chat") store.toggleSidebarTab("agentY-chat");
    }
  } catch (_) {}
  // Sampled BEFORE send(), which decides then and there whether to queue.
  const wasBusy = chat.streaming;
  const dry = !!opts.dryRun;
  chat._dryRunOnce = dry;   // one-shot; send() consumes it
  chat.input.value = String(text || (dry ? "Dry run this workflow" : "Run this workflow"));
  chat.send();
  if (wasBusy) {
    return `Queued — ${hooks.length} hook(s) ${dry ? "will be dry-run" : "will run"} `
         + "when the current turn finishes.";
  }
  return dry
    ? `Dry run — walking ${hooks.length} hook(s), building the graphs, generating nothing…`
    : `Running ${hooks.length} agentY hook(s)…`;
};

// Feedback from the ComfyUI Image Viewer's annotation tool ("Send to agentY"): the text the
// viewer wrote about the marks, and the flattened pictures it saved. It goes in as
// the user's own next message - the same send() a typed message takes - so a running
// turn is interjected into, a stopped review is answered, and an idle panel starts
// a turn. Nothing here is a second path; the viewer reaches it through
// window.agentYViewerBridge.feedback (agent_viewer_bridge.js).
window.agentYSendFeedback = ({ text, files } = {}) => {
  if (!_AGENTY_CHAT) _AGENTY_CHAT = new AgentChat();
  const chat = _AGENTY_CHAT;
  const paths = (files || []).map(String).filter(Boolean);
  try {
    const em = app.extensionManager;
    const store = (em && em.sidebarTab) || em;
    if (store && typeof store.toggleSidebarTab === "function") {
      if (store.activeSidebarTabId !== "agentY-chat") store.toggleSidebarTab("agentY-chat");
    }
  } catch (_) {}
  chat.attachments = paths.map((p) => ({ path: p, name: p.split("/").pop().split(String.fromCharCode(92)).pop() }));
  try { chat._renderAttachments(); } catch (_) {}
  chat.input.value = String(text || "");
  const wasBusy = chat.streaming;
  chat.send();
  return wasBusy ? "Sent into the running turn." : "Sent to agentY.";
};

app.registerExtension({
  name: "agentY.chat.sidebar",
  async setup() {
    const register = () => {
      if (!app.extensionManager || !app.extensionManager.registerSidebarTab) return false;
      app.extensionManager.registerSidebarTab({
        id: "agentY-chat",
        icon: "pi pi-comments",
        title: "agentY",
        tooltip: "Chat with agentY — generate/edit media as graph nodes",
        type: "custom",
        render: (elm) => {
          if (!_AGENTY_CHAT) _AGENTY_CHAT = new AgentChat();
          _AGENTY_CHAT.mount(elm);
        },
      });
      console.log("[agentY] chat sidebar tab registered");
      return true;
    };
    if (!register()) {
      console.warn("[agentY] extensionManager.registerSidebarTab unavailable — update ComfyUI frontend to use the chat sidebar.");
    }
  },
});
