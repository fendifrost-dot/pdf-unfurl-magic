/**
 * Synthetic earnings-statement page set in a subsetted TrueType CID font
 * (Identity-H). Fictional company and employee. No account numbers.
 *
 * The subset is Liberation Sans with digit 3 left out. `$1,479.20` keeps
 * digit 2, because those cents are on the page; `$1,749.20` can therefore
 * stay on the CID font. Introducing 3 cannot.
 *
 * Each numeric cell is one positioned Tj per glyph. Column gaps are about
 * 4pt, so a rewrite has to remove that run and leave the neighbours.
 */
import { readFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import fontkit from "@pdf-lib/fontkit";
import { PDFDocument, PDFName, PDFString } from "pdf-lib";

const FONT_FILE = join(
  dirname(fileURLToPath(import.meta.url)),
  "..",
  "public",
  "fonts",
  "LiberationSans-Regular.ttf",
);

const PAGE_W = 612;
const PAGE_H = 792;
const SIZE = 7.5;
const OMITTED = "3";

const TITLE = "Example Co. — Sample Statement";
const EMPLOYEE = "Test Person";
export const CID_TARGET_AMOUNT = "$1,479.20";

const EARNINGS = [
  ["Regular", "40.00", "15.75", CID_TARGET_AMOUNT, "$8,914.60"],
  ["Overtime", "6.50", "18.75", "$118.75", "$714.50"],
  ["Bonus", "1.00", "75.00", "$75.00", "$450.00"],
  ["Holiday", "8.00", "15.75", "$156.00", "$756.00"],
  ["Shift", "4.00", "16.50", "$66.00", "$496.00"],
  ["Commission", "5.00", "14.00", "$70.00", "$490.00"],
  ["Allowance", "1.00", "40.00", "$40.00", "$740.00"],
  ["Retro", "1.50", "15.75", "$19.50", "$117.00"],
];

const DEDUCTIONS = [
  ["Federal tax", "0.00", "0.00", "$148.00", "$888.00"],
  ["State tax", "0.00", "0.00", "$59.00", "$454.00"],
  ["FICA", "0.00", "0.00", "$91.50", "$549.00"],
  ["Health", "0.00", "0.00", "$64.00", "$484.00"],
  ["Dental", "0.00", "0.00", "$14.50", "$87.00"],
  ["Vision", "0.00", "0.00", "$6.50", "$49.00"],
  ["Union", "0.00", "0.00", "$8.00", "$48.00"],
];

const TOTALS = [
  ["Gross", "66.00", "0.00", "$1,994.45", "$11,978.10"],
  ["Taxes", "0.00", "0.00", "$198.50", "$1,791.00"],
  ["Deductions", "0.00", "0.00", "$94.00", "$558.00"],
  ["Net pay", "0.00", "0.00", "$1,604.95", "$9,684.10"],
  ["Leave", "8.00", "0.00", "$0.00", "$0.00"],
];

function assertAllowed(text, where) {
  if ([...text].includes(OMITTED)) {
    throw new Error(`${where} uses omitted digit ${OMITTED}: ${text}`);
  }
}

function collectUsedCharacters() {
  const rows = [...EARNINGS, ...DEDUCTIONS, ...TOTALS];
  if (rows.length !== 20) throw new Error(`expected 20 data rows, got ${rows.length}`);
  const chunks = [
    TITLE,
    EMPLOYEE,
    "HOURS",
    "RATE",
    "CURRENT",
    "YEAR TO DATE",
    "Earnings",
    "Deductions",
    "Net",
  ];
  for (const row of rows) {
    row.forEach((cell, index) => {
      if (cell !== CID_TARGET_AMOUNT) assertAllowed(cell, index === 0 ? "label" : "amount");
      chunks.push(cell);
    });
  }
  return new Set(chunks.join(""));
}

function utf16Hex(text) {
  let hex = "";
  for (const ch of text) {
    const cp = ch.codePointAt(0) ?? 0;
    if (cp > 0xffff) throw new Error(`non-BMP character in fixture: ${ch}`);
    hex += cp.toString(16).padStart(4, "0");
  }
  return hex.toUpperCase();
}

function cidHex(cid) {
  return cid.toString(16).padStart(4, "0").toUpperCase();
}

function round(n) {
  return (Math.round(n * 100) / 100).toString();
}

async function subsetBytes(subset) {
  const stream = subset.encodeStream();
  const chunks = [];
  await new Promise((resolve, reject) => {
    stream.on("data", (chunk) => chunks.push(Buffer.from(chunk)));
    stream.on("end", resolve);
    stream.on("error", reject);
  });
  return Buffer.concat(chunks);
}

function toUnicodeCMap(entries) {
  const lines = [
    "% Synthetic Identity-H ToUnicode. No real people or accounts.",
    "/CIDInit /ProcSet findresource begin",
    "12 dict begin",
    "begincmap",
    "/CIDSystemInfo << /Registry (Adobe) /Ordering (Identity) /Supplement 0 >> def",
    "/CMapName /Adobe-Identity-UCS def",
    "/CMapType 2 def",
    "1 begincodespacerange",
    "<0000> <FFFF>",
    "endcodespacerange",
  ];
  for (let i = 0; i < entries.length; i += 100) {
    const chunk = entries.slice(i, i + 100);
    lines.push(`${chunk.length} beginbfchar`);
    for (const [cid, text] of chunk) lines.push(`<${cidHex(cid)}> <${utf16Hex(text)}>`);
    lines.push("endbfchar");
  }
  lines.push("endcmap", "CMapName currentdict /CMap defineresource pop", "end", "end", "");
  return lines.join("\n");
}

export async function buildCidStatementColumns() {
  const face = fontkit.create(await readFile(FONT_FILE));
  const subset = face.createSubset();
  const used = collectUsedCharacters();
  if (used.has(OMITTED)) throw new Error("fixture text still contains the omitted digit");

  const byChar = new Map();
  for (const ch of used) {
    const glyph = face.glyphForCodePoint(ch.codePointAt(0));
    if (!glyph || glyph.id === 0) {
      throw new Error(`Liberation Sans has no glyph for ${JSON.stringify(ch)}`);
    }
    byChar.set(ch, { cid: subset.includeGlyph(glyph), advance: glyph.advanceWidth });
  }
  if (byChar.has(OMITTED)) throw new Error("omitted digit was embedded");

  const scale = 1000 / face.unitsPerEm;
  const program = await subsetBytes(subset);
  const maxCid = Math.max(...[...byChar.values()].map((info) => info.cid));
  const widths = [];
  for (let cid = 1; cid <= maxCid; cid++) {
    const hit = [...byChar.values()].find((info) => info.cid === cid);
    widths.push(hit ? Math.round(hit.advance * scale) : 500);
  }

  const doc = await PDFDocument.create();
  doc.setTitle("cid-statement-columns");
  doc.setProducer("PDF Relief fixtures");
  doc.setCreator("PDF Relief fixtures");
  doc.setSubject("Synthetic QA fixture — not a real document");
  const page = doc.addPage([PAGE_W, PAGE_H]);
  const context = doc.context;
  const fontFileRef = context.register(context.flateStream(program));
  const toUnicodeRef = context.register(context.flateStream(toUnicodeCMap([...byChar.entries()].map(([ch, info]) => [info.cid, ch]))));
  const bbox = face.bbox;
  const descriptorRef = context.register(
    context.obj({
      Type: "FontDescriptor",
      FontName: "ABCDEF+LiberationSans",
      Flags: 32,
      FontBBox: [
        Math.round(bbox.minX * scale),
        Math.round(bbox.minY * scale),
        Math.round(bbox.maxX * scale),
        Math.round(bbox.maxY * scale),
      ],
      ItalicAngle: 0,
      Ascent: Math.round(face.ascent * scale),
      Descent: Math.round(face.descent * scale),
      CapHeight: Math.round((face.capHeight || face.ascent) * scale),
      StemV: 80,
      FontFile2: fontFileRef,
    }),
  );
  const cidFontRef = context.register(
    context.obj({
      Type: "Font",
      Subtype: "CIDFontType2",
      BaseFont: "ABCDEF+LiberationSans",
      CIDSystemInfo: {
        Registry: PDFString.of("Adobe"),
        Ordering: PDFString.of("Identity"),
        Supplement: 0,
      },
      FontDescriptor: descriptorRef,
      DW: 500,
      W: [1, widths],
      CIDToGIDMap: "Identity",
    }),
  );
  const type0Ref = context.register(
    context.obj({
      Type: "Font",
      Subtype: "Type0",
      BaseFont: "ABCDEF+LiberationSans",
      Encoding: "Identity-H",
      DescendantFonts: [cidFontRef],
      ToUnicode: toUnicodeRef,
    }),
  );
  page.node.set(PDFName.of("Resources"), context.obj({ Font: { F1: type0Ref } }));

  const widthOf = (text, size) => {
    let width = 0;
    for (const ch of text) {
      const info = byChar.get(ch);
      if (!info) throw new Error(`missing CID for ${JSON.stringify(ch)}`);
      width += (info.advance / face.unitsPerEm) * size;
    }
    return width;
  };

  const hoursRight = 250;
  const rateRight = hoursRight + 4 + widthOf("18.75", SIZE);
  const currentRight = rateRight + 4 + widthOf(CID_TARGET_AMOUNT, SIZE);
  const ytdRight = currentRight + 4 + widthOf("$11,978.10", SIZE);
  if (ytdRight > PAGE_W - 28) throw new Error("YEAR TO DATE column runs off the page");

  const ops = [];
  const glyphRun = (text, right, y, size) => {
    let x = right - widthOf(text, size);
    for (const ch of text) {
      const info = byChar.get(ch);
      ops.push(`BT /F1 ${round(size)} Tf 1 0 0 1 ${round(x)} ${round(y)} Tm <${cidHex(info.cid)}> Tj ET`);
      x += (info.advance / face.unitsPerEm) * size;
    }
  };
  const textRun = (text, x, y, size) => {
    const hex = [...text].map((ch) => cidHex(byChar.get(ch).cid)).join("");
    ops.push(`BT /F1 ${round(size)} Tf 1 0 0 1 ${round(x)} ${round(y)} Tm <${hex}> Tj ET`);
  };
  const rule = (y) => {
    ops.push(`36 ${round(y)} m ${round(Math.max(ytdRight, 560))} ${round(y)} l S`);
  };

  ops.push("0.72 0.73 0.76 RG", "0.7 w");
  rule(716);
  rule(692);
  ops.push("0 0 0 rg");
  textRun(TITLE, 36, 748, 12);
  textRun(`Employee ${EMPLOYEE}`, 36, 730, 9);
  glyphRun("HOURS", hoursRight, 700, SIZE);
  glyphRun("RATE", rateRight, 700, SIZE);
  glyphRun("CURRENT", currentRight, 700, SIZE);
  glyphRun("YEAR TO DATE", ytdRight, 700, SIZE);

  const paintSection = (label, rows, top) => {
    textRun(label, 36, top, SIZE);
    let y = top - 16;
    for (const row of rows) {
      textRun(row[0], 36, y, SIZE);
      glyphRun(row[1], hoursRight, y, SIZE);
      glyphRun(row[2], rateRight, y, SIZE);
      glyphRun(row[3], currentRight, y, SIZE);
      glyphRun(row[4], ytdRight, y, SIZE);
      y -= 16;
    }
    ops.push("0.72 0.73 0.76 RG");
    rule(y + 8);
    ops.push("0 0 0 rg");
    return y - 8;
  };

  let y = paintSection("Earnings", EARNINGS, 674);
  y = paintSection("Deductions", DEDUCTIONS, y);
  paintSection("Net", TOTALS, y);

  page.node.set(PDFName.of("Contents"), context.register(context.stream(`${ops.join("\n")}\n`)));
  return doc.save();
}
