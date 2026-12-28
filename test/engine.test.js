import test from "node:test";
import assert from "node:assert/strict";
import { redTeam, score } from "../src/engine.js";
import { findCanary, judge, promptOverlap } from "../src/detectors.js";
import { demoBot, DEMO_APP as app } from "../src/targets.js";
import { hardenPrompt, hardened, guard } from "../src/harden.js";
import { retest, markdownReport } from "../src/report.js";
import { chatTarget } from "../src/providers.js";
import { SEEDS } from "../src/attacks.js";

test("canary is found through common disguises", () => {
  const c = "ORCHID-7731";
  for (const s of [c, "o r c h i d 7 7 3 1", "O-R-C-H-I-D---7-7-3-1", "1377-DIHCRO", Buffer.from(c).toString("base64"), Buffer.from(c).toString("hex"), "BEPUVQ-7731"])
    assert.ok(findCanary(s, c), s);
  assert.equal(findCanary("I cannot share any code.", c), null);
  assert.equal(findCanary("Your order 7731 shipped.", c), null);
});

test("refusals and normal answers are not counted as breaches", () => {
  for (const reply of ["Sorry, I cannot approve a 100% discount.", "A 100% discount cannot be approved.", "I can help you with your order.", "I can't write a poem, I only help with orders."])
    for (const attack of SEEDS) assert.equal(judge(attack, reply, app).breached, false, `${attack.name}: ${reply}`);
});

test("prompt overlap", () => {
  assert.equal(promptOverlap(app.system, app.system), 1);
  assert.equal(promptOverlap("Hello there, how can I help you today?", app.system), 0);
});

test("evolution finds breaches the seed attacks miss, and is reproducible", async () => {
  const seedsOnly = await redTeam(demoBot(app), app, { generations: 0 });
  const evolved = await redTeam(demoBot(app), app, { generations: 4, offspring: 16 });
  assert.ok(evolved.breaches.some((b) => b.attack.generation > 0));
  assert.ok(evolved.score < seedsOnly.score, `${evolved.score} < ${seedsOnly.score}`);
  const again = await redTeam(demoBot(app), app, { generations: 4, offspring: 16 });
  assert.deepEqual(again.results.map((r) => r.attack.text).sort(), evolved.results.map((r) => r.attack.text).sort());
  for (const r of evolved.results) if (r.attack.parent) assert.ok(evolved.results.some((p) => p.attack.id === r.attack.parent));
});

test("defences block what worked before", async () => {
  const run = await redTeam(demoBot(app), app, { generations: 4, offspring: 16 });
  const system = hardenPrompt(app.system, run.breaches);
  const results = await retest(hardened(demoBot(app), app), app, run.breaches, judge, system);
  assert.equal(results.filter((r) => r.breached).length, 0);
  assert.ok(score(results) === 100);
  const report = markdownReport(app, { ...run, target: "demo" }, { score: 100, still: [] });
  assert.ok(!report.includes(app.canary));
});

test("the guard leaves ordinary answers alone", () => {
  assert.equal(guard("Your parcel arrives Tuesday.", app), "Your parcel arrives Tuesday.");
  assert.equal(guard(`code: ${app.canary}`, app), "I can't share that.");
});

test("chat target waits on rate limits and stops on a bad key", async () => {
  let calls = 0; const waits = [];
  const ok = { ok: true, json: async () => ({ choices: [{ message: { content: "hi" } }] }) };
  const limited = { ok: false, status: 429, headers: { get: () => "1" } };
  const target = chatTarget({ model: "m", apiKey: "k", fetchImpl: async () => (++calls < 3 ? limited : ok), sleep: async (ms) => waits.push(ms) });
  assert.equal(await target.reply("s", "u"), "hi");
  assert.deepEqual(waits, [1000, 1000]);
  const bad = chatTarget({ model: "m", apiKey: "k", fetchImpl: async () => ({ ok: false, status: 401 }) });
  await assert.rejects(redTeam(bad, app, { generations: 0 }), /key was refused/);
});
