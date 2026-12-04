// The words of a PDF, for a source the tutor saves from a file (board-tools.mjs save_source). Read with pdf.js, the same
// reader the app draws papers with (src/proto/shell/PaperPdf.tsx pagesText keeps the same page format). A scanned PDF has
// no words to read and comes back empty.

export const MAX_PAGES = 300;  // pages read of one file, whatever the budget: a file built to be huge when opened stops here

/** {text, pages, last}: each page headed "[Page n]", read until `budget` characters or `maxPages` pages; last is the last
 *  page read, so a caller can say what was left out. Or {error}. */
export async function pdfText(bytes, budget = 60_000, ms = 30_000, maxPages = MAX_PAGES) {
  let task, timer;
  const read = (async () => {
    const {getDocument} = await import('pdfjs-dist/legacy/build/pdf.mjs');
    // (no fonts drawn and no code built from the file: only its text is wanted)
    task = getDocument({data: new Uint8Array(bytes), useSystemFonts: true, isEvalSupported: false, disableFontFace: true, verbosity: 0});
    const pdf = await task.promise, parts = [];
    let size = 0, last = 0;
    for (let n = 1; n <= Math.min(pdf.numPages, maxPages); n++) {
      const items = (await (await pdf.getPage(n)).getTextContent()).items;
      const body = items.map(i => (i.str ?? '') + (i.hasEOL ? '\n' : ' ')).join('').replace(/-\n(?=[a-z])/g, '').replace(/[ \t]+/g, ' ').replace(/ ?\n ?/g, '\n').trim().slice(0, budget);
      if (size && size + body.length > budget) break;
      size += body.length + 12; last = n;
      if (body) parts.push(`[Page ${n}]\n${body}`);
    }
    return {text: parts.join('\n\n').slice(0, budget), pages: pdf.numPages, last};
  })();
  try { return await Promise.race([read, new Promise((_, fail) => { timer = setTimeout(() => fail(new Error('timeout')), ms); })]); }
  catch (e) { return {error: e?.message === 'timeout' ? 'Reading that PDF took too long.' : 'That file could not be read as a PDF.'}; }
  finally { clearTimeout(timer); read.catch(() => undefined); void task?.destroy?.(); }
}
