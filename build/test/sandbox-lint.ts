// Runs the skill's lint.py and build.py on the 2-atom fixture inside a real Vercel Sandbox (no model calls).
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { Sandbox } from "@vercel/sandbox";
import { FILES } from "../bundle.gen";

const fx = (f: string) => readFileSync(join(import.meta.dirname, "fixture", f), "utf8");
const root = "/vercel/sandbox";
const sb = await Sandbox.create({ token: process.env.VERCEL_TOKEN!, teamId: process.env.VERCEL_TEAM_ID!, projectId: process.env.VERCEL_PROJECT_ID!, timeout: 300_000, persistent: false });
try {
  const files = { ...FILES, "topic/src/meta.json": fx("meta.json"), "topic/src/atoms/a1.json": fx("a1.json"), "topic/src/atoms/a2.json": fx("a2.json") };
  await sb.writeFiles(Object.entries(files).map(([p, content]) => ({ path: `${root}/${p}`, content })));
  for (const s of ["lint", "build"]) {
    const r = await sb.runCommand({ cmd: "python3", args: [`skill/scripts/${s}.py`, "topic"], cwd: root });
    console.log(s, "exit", r.exitCode, (await r.stdout()).trim(), (await r.stderr()).trim());
  }
  const v = await sb.runCommand({ cmd: "python3", args: ["--version"], cwd: root });
  console.log((await v.stdout()).trim());
} finally {
  await sb.delete();
}
