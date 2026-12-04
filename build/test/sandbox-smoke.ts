// Smoke test of vercelHost: real sandbox, real upload and runner, a deliberately invalid provider key (no model spend).
//   VERCEL_TOKEN=... VERCEL_TEAM_ID=... VERCEL_PROJECT_ID=... node build/test/.out/sandbox-smoke.mjs
import { pickHost } from "../hosts";

const host = pickHost(process.env);
const t0 = Date.now();
const h = await host.start({ slug: "smoke", title: "Smoke", goal: "smoke test", provider: "openrouter", model: "deepseek/deepseek-v4-flash" }, "sk-or-v1-invalid-smoke");
console.log("started", h, `${((Date.now() - t0) / 1000).toFixed(1)} s`);
for (let i = 0; i < 30; i++) {
  await new Promise((r) => setTimeout(r, 5000));
  const p = await host.progress(h);
  console.log(`${((Date.now() - t0) / 1000).toFixed(0)} s running=${p.running}`, JSON.stringify(p.events));
  if (p.events.length || !p.running) break;
}
await host.stop(h);
console.log("stopped and deleted");
