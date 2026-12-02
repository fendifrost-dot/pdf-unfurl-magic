import { describe, expect, it } from "vitest";
import { getDocument, GlobalWorkerOptions } from "pdfjs-dist/legacy/build/pdf.mjs";
import { extractLines, type TextLine } from "../src/lib/pdf-runtime";
import {
  applyTextPatchesWithReport,
  inspectTextPatch,
  listPageEmbeddedFonts,
  unicodeShows,
  listPageTextShows,
} from "../src/lib/pdf-text-edit";
import { patchesFromEdit } from "../src/lib/text-align";
import { fitFontSize } from "../src/lib/text-helpers";
import { pageContentLatin1 } from "./helpers/pdf-ops.mjs";
import { loadFixture } from "./helpers/load-fixture.mjs";

GlobalWorkerOptions.workerSrc = new URL(
  "../node_modules/pdfjs-dist/legacy/build/pdf.worker.min.mjs",
  import.meta.url,
).href;

const TARGET = "$1,479.20";

async function openPdf(bytes: Uint8Array) {
  return getDocument({ data: bytes.slice(), disableWorker: true }).promise;
}

function runsOf(lines: TextLine[]): TextLine[] {
  return lines.flatMap((line) => (line.members?.length ? line.members : [line]));
}

function cell(lines: TextLine[], text: string): TextLine {
  const run = runsOf(lines).find((item) => item.text.trim() === text);
  if (!run) throw new Error(`missing cell ${text}`);
  return run;
}

function rules(content: string): string[] {
  return content.match(/[\d.\-]+ [\d.\-]+ m [\d.\-]+ [\d.\-]+ l S/g) ?? [];
}

async function edited(next: string) {
  const { bytes } = await loadFixture("cid-statement-columns.pdf");
  const source = new Uint8Array(bytes);
  const beforeDoc = await openPdf(source);
  const beforeLines = await extractLines(beforeDoc, 1, source.slice().buffer);
  const run = cell(beforeLines, TARGET);
  const patches = patchesFromEdit({ line: run, text: next });
  const patch = patches[0];
  if (!patch) throw new Error("no patch");
  const inspection = await inspectTextPatch(source.slice().buffer, patch);
  const { bytes: out, reports } = await applyTextPatchesWithReport(source.slice().buffer, patches);
  const afterDoc = await openPdf(out);
  const afterLines = await extractLines(afterDoc, 1, out.slice().buffer);
  const shown = (await unicodeShows(out.slice().buffer, 1, await listPageTextShows(out.slice().buffer, 1)))
    .map((show) => show.text)
    .join("");
  return { source, run, patch, inspection, out, reports, beforeLines, afterLines, shown };
}

describe("cid statement columns", () => {
  it("keeps $1,479.20 → $2,479.20 on the CID subset and drops the old glyphs", async () => {
    const next = "$2,479.20";
    const { source, run, inspection, out, reports, beforeLines, afterLines, shown } = await edited(next);
    expect(reports[0]?.method).toBe("in-place");
    expect(inspection.method).toBe("in-place");
    expect(cell(afterLines, next).text).toBe(next);
    expect(shown).not.toContain("1,479.20");
    expect(Buffer.from(out).toString("latin1")).not.toContain("1,479.20");

    const beforeFonts = (await listPageEmbeddedFonts(source.slice().buffer, 1)).map((font) => font.baseFont);
    const afterFonts = (await listPageEmbeddedFonts(out.slice().buffer, 1)).map((font) => font.baseFont);
    expect(afterFonts).toEqual(beforeFonts);

    const beforeRight = run.x + run.width;
    const after = cell(afterLines, next);
    expect(Math.abs(after.x + after.width - beforeRight)).toBeLessThan(1.25);
    expect(after.x).toBeGreaterThanOrEqual(run.x - 0.8);
    const quoted = fitFontSize(next, run.fontSize, run.width);
    expect(after.fontSize).toBeGreaterThanOrEqual(quoted - 0.05);

    const afterRuns = runsOf(afterLines);
    for (const prior of runsOf(beforeLines)) {
      if (prior.text.trim() === TARGET) continue;
      const match = afterRuns
        .filter((item) => item.text === prior.text)
        .sort(
          (a, b) =>
            Math.hypot(a.x - prior.x, a.y - prior.y) - Math.hypot(b.x - prior.x, b.y - prior.y),
        )[0];
      expect(match, prior.text).toBeDefined();
      expect(Math.abs((match?.x ?? 0) - prior.x)).toBeLessThan(0.6);
      expect(Math.abs((match?.y ?? 0) - prior.y)).toBeLessThan(0.6);
    }
    expect(rules(await pageContentLatin1(out, 1))).toEqual(rules(await pageContentLatin1(source, 1)));
  });

  it("rewrites $1,749.20 without embedding a fallback font", async () => {
    const next = "$1,749.20";
    const { source, out, reports, afterLines, shown } = await edited(next);
    expect(reports[0]?.method).toBe("in-place");
    expect(cell(afterLines, next).text).toBe(next);
    expect(shown).not.toContain("1,479.20");
    const beforeFonts = (await listPageEmbeddedFonts(source.slice().buffer, 1)).map((font) => font.baseFont);
    const afterFonts = (await listPageEmbeddedFonts(out.slice().buffer, 1)).map((font) => font.baseFont);
    expect(afterFonts).toEqual(beforeFonts);
  });

  it("embeds Liberation Sans when the subset has no digit 3", async () => {
    const next = "$3,479.20";
    const { source, run, inspection, out, reports, beforeLines, afterLines, shown } = await edited(next);
    expect(reports[0]?.method).toBe("redraw-unicode");
    expect(inspection.method).toBe("redraw-unicode");
    expect(inspection.fontLabel).toBe("Liberation Sans");
    expect(reports[0]?.fontLabel).toBe("Liberation Sans");
    expect(reports[0]?.warning).toMatch(/Liberation Sans/);
    const after = cell(afterLines, next);
    expect(after.text).toBe(next);
    expect(shown).not.toContain("1,479.20");
    expect(Math.abs(after.x + after.width - (run.x + run.width))).toBeLessThan(1.25);
    expect(after.x).toBeGreaterThanOrEqual(run.x - 0.8);
    const afterRuns = runsOf(afterLines);
    for (const prior of runsOf(beforeLines)) {
      if (prior.text.trim() === TARGET) continue;
      const match = afterRuns
        .filter((item) => item.text === prior.text)
        .sort(
          (a, b) =>
            Math.hypot(a.x - prior.x, a.y - prior.y) - Math.hypot(b.x - prior.x, b.y - prior.y),
        )[0];
      expect(match, prior.text).toBeDefined();
      expect(Math.abs((match?.x ?? 0) - prior.x)).toBeLessThan(0.6);
      expect(Math.abs((match?.y ?? 0) - prior.y)).toBeLessThan(0.6);
    }
    expect(rules(await pageContentLatin1(out, 1))).toEqual(rules(await pageContentLatin1(source, 1)));
  });
});
