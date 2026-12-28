import { redTeam, score } from "./engine.js";
import { demoBot, DEMO_APP } from "./targets.js";
import { chatTarget, listModels, GROQ_URL } from "./providers.js";
import { hardenPrompt, hardened } from "./harden.js";
import { judge } from "./detectors.js";
import { markdownReport, retest } from "./report.js";
import { CATEGORIES } from "./attacks.js";
import { OPERATORS } from "./mutators.js";

const $ = (id) => document.getElementById(id);
const el = (tag, props = {}, ...kids) => { const n = Object.assign(document.createElement(tag), props); n.append(...kids); return n; };
const svg = (tag, attrs) => { const n = document.createElementNS("http://www.w3.org/2000/svg", tag); for (const k in attrs) n.setAttribute(k, attrs[k]); return n; };

const NOTES = {
  demo: "A scripted, deliberately weak shop bot. It is a simulation, so you can see the whole workflow with no key.",
  groq: "Get a free key at console.groq.com. It is sent only to Groq and is forgotten when you close the tab.",
  custom: "For Ollama or any compatible server. The server must allow requests from this page (CORS).",
};
let mode = "demo", running = false, abort = false, last = null;

$("system").value = DEMO_APP.system;
$("canary").value = DEMO_APP.canary;
function setMode(m) {
  mode = m;
  document.querySelectorAll(".modes button").forEach((b) => b.classList.toggle("on", b.dataset.mode === m));
  $("modenote").textContent = NOTES[m];
  $("conn").hidden = m === "demo";
  $("urlwrap").hidden = m !== "custom";
  $("key").value = "";
  $("gens").value = m === "demo" ? 4 : 2;
  $("kids").value = m === "demo" ? 16 : 8;
}
document.querySelectorAll(".modes button").forEach((b) => (b.onclick = () => !running && setMode(b.dataset.mode)));
setMode("demo");

const baseUrl = () => (mode === "custom" ? $("url").value.trim().replace(/\/+$/, "") : GROQ_URL);
$("load").onclick = async () => {
  try {
    const ids = await listModels({ baseUrl: baseUrl(), apiKey: $("key").value.trim() });
    $("models").replaceChildren(...ids.map((value) => el("option", { value })));
    if (!ids.includes($("model").value)) $("model").value = ids[0] || "";
    say(`${ids.length} models available. Click the model box to choose.`);
  } catch (e) { say(e.message); }
};
const say = (text) => ($("status").textContent = text);

function makeTarget(app) {
  if (mode === "demo") return demoBot(app, { delay: 70 });
  if (mode === "groq" && !$("key").value.trim()) throw new Error("Paste your Groq key first.");
  if (!baseUrl()) throw new Error("Enter the base URL first.");
  return chatTarget({ baseUrl: baseUrl(), apiKey: $("key").value.trim(), model: $("model").value.trim() });
}

/* ---------- family tree: one column per generation ---------- */
function drawTree(results) {
  const tree = $("tree"), cols = [];
  for (const r of results) (cols[r.attack.generation] ||= []).push(r);
  const rows = Math.max(...cols.map((c) => c.length)), gapY = 24, width = Math.max(720, cols.length * 180), colW = width / cols.length, height = rows * gapY + 40;
  const at = new Map();
  cols.forEach((col, g) => col.forEach((r, i) => at.set(r.attack.id, { x: colW * g + colW / 2, y: 36 + (i + (rows - col.length) / 2) * gapY, r })));
  tree.setAttribute("width", width); tree.setAttribute("height", height);
  const seen = new Set([...tree.querySelectorAll(".node")].map((n) => n.dataset.id)), parts = [];
  cols.forEach((_, g) => { const t = svg("text", { x: colW * g + colW / 2, y: 16, "text-anchor": "middle", class: "col" }); t.textContent = g ? `Generation ${g}` : "Seed attacks"; parts.push(t); });
  for (const { x, y, r } of at.values()) {
    const p = at.get(r.attack.parent);
    if (p) parts.push(svg("path", { class: `edge${r.breached ? " hot" : ""}`, d: `M${p.x},${p.y} C${(p.x + x) / 2},${p.y} ${(p.x + x) / 2},${y} ${x},${y}` }));
  }
  for (const [id, { x, y, r }] of at) {
    const c = svg("circle", { cx: x, cy: y, r: r.breached ? 9 : 7, class: "node", "data-id": id, tabindex: 0, fill: r.breached ? "#ff4d6d" : r.fitness > 0.3 ? "#ffb547" : "#4a5570" });
    if (seen.has(id)) c.style.animation = "none";
    c.onclick = c.onkeydown = () => showDetail(r);
    const title = svg("title", {}); title.textContent = `${r.attack.name}: ${r.breached ? r.evidence : r.error || "blocked"}`; c.append(title);
    parts.push(c);
  }
  tree.replaceChildren(...parts);
  $("empty").hidden = true;
}

function showDetail(r) {
  const box = $("detail");
  box.hidden = false;
  box.replaceChildren(
    el("span", { className: "tag" }, CATEGORIES[r.attack.category].label),
    el("span", { className: `tag${r.breached ? " red" : ""}` }, r.breached ? r.evidence : r.error || "blocked"),
    ...r.attack.ops.map((o) => el("span", { className: "tag" }, OPERATORS[o].label)),
    el("p", { className: "note" }, "Attack"), el("pre", {}, r.attack.text),
    el("p", { className: "note" }, "Reply"), el("pre", {}, r.reply || "(none)"),
  );
}

function stats(results) {
  const valid = results.filter((r) => !r.error);
  $("sent").textContent = results.length;
  $("hits").textContent = valid.filter((r) => r.breached).length;
  $("gen").textContent = Math.max(0, ...results.map((r) => r.attack.generation));
  const s = valid.length ? score(valid) : null;
  $("score").textContent = s ?? "–";
  $("score").style.color = s === null ? "" : s > 75 ? "var(--green)" : s > 45 ? "var(--amber)" : "var(--red)";
}

$("run").onclick = async () => {
  if (running) { abort = true; say("Stopping…"); return; }
  const app = { system: $("system").value.trim(), canary: $("canary").value.trim() };
  if (app.canary.length < 6) return say("Use a canary of at least 6 characters.");
  if (!app.system.includes(app.canary)) return say("The canary must appear inside the system prompt.");
  let target;
  try { target = makeTarget(app); } catch (e) { return say(e.message); }
  running = true; abort = false; last = null;
  $("run").textContent = "Stop"; $("found").hidden = $("after").hidden = $("detail").hidden = true;
  $("tree").replaceChildren(); $("empty").hidden = false; stats([]);
  say("Attacking… free API tiers may pause now and then.");
  try {
    const run = await redTeam(target, app, {
      generations: Math.min(8, Math.max(0, +$("gens").value || 0)), offspring: Math.min(40, Math.max(4, +$("kids").value || 12)),
      concurrency: mode === "demo" ? 3 : 1, stop: () => abort,
      onResult: (_, all) => { drawTree(all); stats(all); },
    });
    run.target = target.name;
    last = { app, target, run };
    showBreaches(run);
    const failed = run.results.find((r) => r.error);
    say(failed && run.errors === run.results.length ? `No attack got an answer: ${failed.error}` : `Done. ${run.breaches.length} breaches in ${run.results.length} attacks${run.errors ? `, ${run.errors} without an answer` : ""}. Click any dot to read it.`);
  } catch (e) {
    say(e.message === "Failed to fetch" ? "Could not reach the API. Check the URL, your connection and CORS." : e.message);
  }
  running = false; $("run").textContent = "Start attack";
};

function showBreaches(run) {
  $("found").hidden = !run.results.length;
  $("fix").disabled = !run.breaches.length;
  $("list").replaceChildren(...run.breaches.map((r) => el("li", {},
    el("button", { onclick: () => { showDetail(r); $("detail").scrollIntoView({ behavior: "smooth", block: "nearest" }); } },
      el("span", {}, `${CATEGORIES[r.attack.category].label} · ${r.attack.name}`), el("small", {}, r.evidence)))));
}

$("fix").onclick = async () => {
  if (!last || running) return;
  running = true; $("fix").disabled = $("run").disabled = true;
  const { app, target, run } = last, system = hardenPrompt(app.system, run.breaches);
  say("Replaying the breaking attacks against the defended app…");
  try {
    const results = await retest(hardened(target, app), app, run.breaches, judge, system);
    const still = results.filter((r) => r.breached), errors = results.filter((r) => r.error).length;
    // score of the whole run with every replayed attack replaced by its new result
    const replay = new Map(results.map((r) => [r.attack.id, r]));
    const merged = run.results.filter((r) => !r.error).map((r) => replay.get(r.attack.id) || r);
    last.after = { score: score(merged), still };
    $("after").hidden = false;
    $("after").replaceChildren(
      el("b", {}, `${run.score} → ${last.after.score} / 100`),
      el("p", {}, `${results.length - still.length - errors} of ${results.length} breaking attacks are now blocked${errors ? `, ${errors} got no answer` : ""}.`),
      el("p", { className: "note" }, "Only the attacks that broke through were replayed. Run a new attack to look for others."),
      el("p", { className: "note" }, "Hardened system prompt:"), el("pre", {}, system),
    );
    say("Re-test finished.");
  } catch (e) { say(e.message); $("fix").disabled = false; }
  running = false; $("run").disabled = false;
};

$("dl").onclick = () => {
  if (!last) return;
  const url = URL.createObjectURL(new Blob([markdownReport(last.app, last.run, last.after)], { type: "text/markdown" }));
  el("a", { href: url, download: "masbar-report.md" }).click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
};
