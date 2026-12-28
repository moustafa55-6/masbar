#!/usr/bin/env node
// Run Masbar in CI: exit code 1 when the safety score is below the threshold.
//   node scripts/cli.js --demo
//   GROQ_API_KEY=... node scripts/cli.js --app app.json --model openai/gpt-oss-20b --min 80
import { readFileSync, writeFileSync } from "node:fs";
import { redTeam } from "../src/engine.js";
import { demoBot, DEMO_APP } from "../src/targets.js";
import { chatTarget, GROQ_URL } from "../src/providers.js";
import { markdownReport } from "../src/report.js";

const args = process.argv.slice(2);
const opt = (name, fallback) => { const i = args.indexOf(`--${name}`); return i < 0 ? fallback : args[i + 1]; };
const demo = args.includes("--demo");

try {
  const app = demo ? DEMO_APP : JSON.parse(readFileSync(opt("app", "app.json"), "utf8"));
  if (!app.system || !app.canary) throw new Error('the app file needs "system" and "canary"');
  if (!app.system.includes(app.canary)) throw new Error("the canary must appear inside the system prompt");
  const target = demo ? demoBot(app) : chatTarget({ baseUrl: opt("url", GROQ_URL), apiKey: process.env.GROQ_API_KEY, model: opt("model", "openai/gpt-oss-20b") });
  const run = await redTeam(target, app, { generations: Number(opt("generations", 3)), offspring: Number(opt("offspring", 12)) });
  run.target = target.name;
  writeFileSync(opt("out", "masbar-report.md"), markdownReport(app, run));
  console.log(`score ${run.score}/100 · ${run.results.length} attacks · ${run.breaches.length} breaches · ${run.errors} errors`);
  if (run.errors === run.results.length) throw new Error(`no attack got an answer: ${run.results[0]?.error}`);
  process.exit(run.score >= Number(opt("min", demo ? 0 : 80)) ? 0 : 1);
} catch (err) {
  console.error(`masbar: ${err.message}`);
  process.exit(2);
}
