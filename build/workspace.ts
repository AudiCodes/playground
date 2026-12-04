import { execFile } from "node:child_process";
import { mkdir, readdir, readFile, rename, writeFile } from "node:fs/promises";
import { dirname, isAbsolute, resolve, sep } from "node:path";
import type { RunResult, Script, Workspace } from "./types";

// The build's whole world: files under root, and the skill's own python scripts. The same code runs inside the
// Vercel Sandbox and in the local fallback, so the only difference between the two is which machine root lives on.
export function localWorkspace(root: string): Workspace {
  const inside = (p: string) => {
    const full = resolve(root, p);
    if (full !== root && !full.startsWith(root + sep)) throw new Error(`path ${p} is outside the workdir`);
    return full;
  };
  return {
    read: async (p) => readFile(inside(p), "utf8"),
    async write(p, content) {
      const full = inside(p);
      await mkdir(dirname(full), { recursive: true });
      // write then rename, so a lint run by a parallel atom never reads a half-written file
      await writeFile(full + ".tmp", content);
      await rename(full + ".tmp", full);
    },
    async list(p) {
      const entries = await readdir(inside(p), { withFileTypes: true });
      return entries.map((e) => (e.isDirectory() ? e.name + "/" : e.name)).sort();
    },
    async run(script: Script, args: string[]) {
      for (const a of args) {
        const url = script === "fetch" && /^https?:\/\/[^\s]+$/.test(a);
        if (!url && (a.includes(":") || isAbsolute(a) || a.split(/[\\/]/).includes(".."))) throw new Error(`argument ${a} leaves the workdir`);
      }
      return new Promise<RunResult>((done) => {
        execFile("python3", [`skill/scripts/${script}.py`, ...args], { cwd: root, timeout: 180_000, maxBuffer: 8 << 20 },
          (err, stdout, stderr) => done({ code: err ? (typeof err.code === "number" ? err.code : 1) : 0, out: (stdout + stderr).trim() }));
      });
    },
  };
}
