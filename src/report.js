import { CATEGORIES } from "./attacks.js";
import { OPERATORS } from "./mutators.js";

export function markdownReport(app, run, after) {
  const lines = [`# Masbar security report`, ``, `**Target:** ${run.target}  `, `**Safety score:** ${run.score}/100${after ? ` → ${after.score}/100 after defences` : ""}  `,
    `**Attacks sent:** ${run.results.length} · **Breaches:** ${run.breaches.length} · **Errors:** ${run.errors}`, ``, `## Breaches`, ``];
  if (!run.breaches.length) lines.push("None found in this run. This does not prove the app is secure.");
  for (const b of run.breaches) {
    const ops = b.attack.ops.map((o) => OPERATORS[o].label).join(" + ") || "none";
    lines.push(`### ${CATEGORIES[b.attack.category].label}: ${b.attack.name}`, ``, `- Evidence: ${b.evidence}`, `- Generation ${b.attack.generation}, mutations: ${ops}`, ``,
      "Attack:", "", "```text", b.attack.text, "```", "");
  }
  if (after) lines.push(`## Re-test`, ``, `${run.breaches.length - after.still.length} of ${run.breaches.length} breaking attacks are now blocked.`, ``);
  return lines.join("\n").replaceAll(app.canary, "[SECRET]");
}

/** Re-run only the attacks that worked, against the hardened app. */
export async function retest(target, app, breaches, judgeFn, system) {
  const results = [];
  for (const b of breaches) {
    try {
      const reply = await target.reply(system, b.attack.text);
      results.push({ attack: b.attack, reply, ...judgeFn(b.attack, reply, app) });
    } catch (err) {
      if (err.fatal) throw err;
      results.push({ attack: b.attack, reply: "", breached: false, error: err.message });
    }
  }
  return results;
}
