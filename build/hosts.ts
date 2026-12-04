// Where a build runs. Both hosts upload the same files (bundle.gen.ts), start `node runner.mjs` with the key in that
// process's env only, and expose progress.jsonl. Convex stores only the Handle, never the key.
import { spawn } from "node:child_process";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Sandbox } from "@vercel/sandbox";
import { FILES } from "./bundle.gen";
import { localWorkspace } from "./workspace";
import type { BuildEvent, Job } from "./types";

export type Handle = { kind: "vercel"; name: string } | { kind: "local"; dir: string; pid: number };
export type Progress = { events: BuildEvent[]; running: boolean };

export interface Host {
  start(job: Job, key: string): Promise<Handle>;
  progress(h: Handle): Promise<Progress>;
  stop(h: Handle): Promise<void>;
}

// Hobby caps a sandbox at 45 minutes (https://vercel.com/docs/sandbox/pricing); a build still running then fails.
export const SANDBOX_TIMEOUT_MS = 45 * 60_000;
const SANDBOX_ROOT = "/vercel/sandbox";

// Only newline-terminated lines are complete: the runner may be mid-append when a poll reads the file.
const parse = (text: string): BuildEvent[] => text.split("\n").slice(0, -1).filter(Boolean).map((l) => JSON.parse(l));
const files = (job: Job) => ({ ...FILES, "job.json": JSON.stringify(job) });

const POPPLER = "export DEBIAN_FRONTEND=noninteractive; apt-get install -y -qq --no-install-recommends poppler-utils || " +
  "(apt-get update -qq && apt-get install -y -qq --no-install-recommends poppler-utils)";

type VercelCreds = { token: string; teamId: string; projectId: string };

export function vercelHost(creds: VercelCreds): Host {
  return {
    async start(job, key) {
      const sandbox = await Sandbox.create({ ...creds, timeout: SANDBOX_TIMEOUT_MS, persistent: false, resources: { vcpus: 2 } });
      try {
        await sandbox.writeFiles(Object.entries(files(job)).map(([path, content]) => ({ path: `${SANDBOX_ROOT}/${path}`, content })));
        // quotecheck reads PDF sources with pdftotext, which the image lacks. The install (about 7 s) runs beside the runner,
        // without the key in its env, and is done long before the first atom's quotecheck; without it quotecheck reads HTML.
        await sandbox.runCommand({ cmd: "sh", args: ["-c", POPPLER], sudo: true, detached: true });
        await sandbox.runCommand({ cmd: "node", args: ["runner.mjs", SANDBOX_ROOT], cwd: SANDBOX_ROOT, env: { PG_KEY: key }, detached: true });
      } catch (e) {
        await sandbox.delete().catch(() => undefined);
        throw e;
      }
      return { kind: "vercel", name: sandbox.name };
    },
    async progress(h) {
      if (h.kind !== "vercel") throw new Error("not a sandbox handle");
      const sandbox = await Sandbox.get({ ...creds, name: h.name });
      if (sandbox.status !== "running") return { events: [], running: false };
      const buf = await sandbox.readFileToBuffer({ path: `${SANDBOX_ROOT}/progress.jsonl` });
      return { events: buf ? parse(buf.toString("utf8")) : [], running: true };
    },
    async stop(h) {
      if (h.kind !== "vercel") throw new Error("not a sandbox handle");
      const sandbox = await Sandbox.get({ ...creds, name: h.name });
      await sandbox.delete();
    },
  };
}

// Fallback when no Vercel token is configured: a temp dir and a child process on the machine running the Convex action
// (this Mac, under `npx convex dev` with a local deployment). Same files, same runner, same events.
export function localHost(): Host {
  return {
    async start(job, key) {
      const dir = await mkdtemp(join(tmpdir(), "pg-build-"));
      const ws = localWorkspace(dir);
      for (const [path, content] of Object.entries(files(job))) await ws.write(path, content);
      const env = Object.fromEntries(Object.entries(process.env).filter(([k]) => !/KEY|TOKEN|SECRET/i.test(k)));
      const child = spawn(process.execPath, [join(dir, "runner.mjs"), dir], { cwd: dir, env: { ...env, PG_KEY: key }, detached: true, stdio: "ignore" });
      child.unref();
      return { kind: "local", dir, pid: child.pid! };
    },
    async progress(h) {
      if (h.kind !== "local") throw new Error("not a local handle");
      let running = true; // checked before reading, so a runner that exits in between still has its last events read
      try {
        process.kill(h.pid, 0);
      } catch {
        running = false;
      }
      const text = await readFile(join(h.dir, "progress.jsonl"), "utf8").catch(() => "");
      return { events: parse(text), running };
    },
    async stop(h) {
      if (h.kind !== "local") throw new Error("not a local handle");
      try {
        process.kill(h.pid);
      } catch {}
      await rm(h.dir, { recursive: true, force: true });
    },
  };
}

// The Claude subscription is reached through a bridge on this machine's loopback, which a sandbox cannot see, so its
// builds always run on the local host; a running build is then polled on whichever host its handle names.
export const hostForJob = (provider: string, env: Record<string, string | undefined>): Host => provider === "claude" ? localHost() : pickHost(env);
export const hostForHandle = (h: Handle, env: Record<string, string | undefined>): Host => h.kind === "local" ? localHost() : pickHost(env);

export function pickHost(env: Record<string, string | undefined>): Host {
  const { VERCEL_TOKEN: token, VERCEL_TEAM_ID: teamId, VERCEL_PROJECT_ID: projectId } = env;
  return token && teamId && projectId ? vercelHost({ token, teamId, projectId }) : localHost();
}
