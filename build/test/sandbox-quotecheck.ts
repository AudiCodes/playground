// Runs quotecheck.py inside a real Vercel Sandbox on an arXiv source, the case that crashed in production on 2026-11-08
// (the sandbox has no pdftotext). Expects one quote found and exit 0, plus a made-up quote reported as a MISS.
import { Sandbox } from "@vercel/sandbox";
import { FILES } from "../bundle.gen";

const root = "/vercel/sandbox";
const meta = { id: "t", title: "t", fallback: "t", order: [], terminal_test: {}, sources: { attn: { cite: "Vaswani et al. 2017", url: "https://arxiv.org/abs/1706.03762", kind: "original", verified: true } } };
const quote = "The dominant sequence transduction models are based on complex recurrent or convolutional neural networks";
const sb = await Sandbox.create({ token: process.env.VERCEL_TOKEN!, teamId: process.env.VERCEL_TEAM_ID!, projectId: process.env.VERCEL_PROJECT_ID!, timeout: 300_000, persistent: false });
try {
  const run = async (evidence: string) => {
    await sb.writeFiles([...Object.entries(FILES), ["topic/src/meta.json", JSON.stringify(meta)], ["topic/src/evidence/a1.md", evidence]]
      .map(([p, content]) => ({ path: `${root}/${p}`, content })));
    const r = await sb.runCommand({ cmd: "python3", args: ["skill/scripts/quotecheck.py", "topic"], cwd: root });
    return `exit ${r.exitCode}\n${(await r.stdout()).trim()}\n${(await r.stderr()).trim()}`;
  };
  console.log(await run(`- pair:0.a (attn)\n> "${quote}"\n`));
  console.log(await run(`- pair:0.a (attn)\n> "Transformers were first trained on recipes from a cookbook in 1950"\n`));
} finally {
  await sb.delete();
}
