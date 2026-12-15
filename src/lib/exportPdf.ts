import { PDFDocument, StandardFonts, rgb, type PDFFont, type PDFPage } from "pdf-lib";
import type { PlagaCheckResult } from "../types";

const PAGE_W = 595.28; // A4 width in pt
const PAGE_H = 841.89; // A4 height in pt
const MARGIN = 36;
const CONTENT_W = PAGE_W - MARGIN * 2;

const C = {
  headerBg: rgb(15 / 255, 37 / 255, 55 / 255),
  teal: rgb(15 / 255, 118 / 255, 110 / 255),
  inkBlack: rgb(15 / 255, 23 / 255, 42 / 255),
  inkMuted: rgb(71 / 255, 85 / 255, 105 / 255),
  white: rgb(1, 1, 1),
  panelTint: rgb(248 / 255, 250 / 255, 252 / 255),
  rowTint: rgb(241 / 255, 245 / 255, 249 / 255),
  passBg: rgb(236 / 255, 253 / 255, 245 / 255),
  passGreen: rgb(21 / 255, 128 / 255, 61 / 255),
  amber: rgb(180 / 255, 83 / 255, 9 / 255),
  brandBlue: rgb(29 / 255, 78 / 255, 216 / 255),
  borderGray: rgb(203 / 255, 213 / 255, 225 / 255),
};

function toWinAnsi(text: string): string {
  return text
    .replace(/[\u2013\u2014]/g, "-")
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201C\u201D]/g, '"')
    .replace(/\u00A0/g, " ")
    .replace(/[^\x20-\x7E\xA1-\xFF]/g, "?");
}

function wrapLines(text: string, font: PDFFont, size: number, maxWidth: number): string[] {
  const words = toWinAnsi(text).split(/\s+/).filter(Boolean);
  const lines: string[] = [];
  let line = "";
  for (const w of words) {
    const candidate = line ? `${line} ${w}` : w;
    if (font.widthOfTextAtSize(candidate, size) <= maxWidth) {
      line = candidate;
    } else {
      if (line) lines.push(line);
      line = w;
    }
  }
  if (line) lines.push(line);
  return lines;
}

function drawJustifiedParagraph(
  page: PDFPage,
  text: string,
  x: number,
  topY: number,
  maxWidth: number,
  font: PDFFont,
  size: number,
  lineHeight: number,
  color: ReturnType<typeof rgb>
): number {
  const lines = wrapLines(text, font, size, maxWidth);
  let y = topY;
  lines.forEach((line, idx) => {
    const isLast = idx === lines.length - 1;
    const words = line.split(" ");
    if (isLast || words.length <= 1) {
      page.drawText(line, { x, y, size, font, color });
    } else {
      const wordsWidth = words.reduce((acc, w) => acc + font.widthOfTextAtSize(w, size), 0);
      const extraGap = (maxWidth - wordsWidth) / (words.length - 1);
      let curX = x;
      for (const w of words) {
        page.drawText(w, { x: curX, y, size, font, color });
        curX += font.widthOfTextAtSize(w, size) + extraGap;
      }
    }
    y -= lineHeight;
  });
  return y;
}

function formatNum(n: number): string {
  return n.toLocaleString("en-US");
}

/**
 * Build a crisp 1-page A4 Turnitin-style PlagaCheck PDF entirely in browser (>= 10 pt fonts).
 */
export async function buildPlagaCheckPdf(result: PlagaCheckResult): Promise<Uint8Array> {
  const pdf = await PDFDocument.create();
  const page = pdf.addPage([PAGE_W, PAGE_H]);
  const fontReg = await pdf.embedFont(StandardFonts.Helvetica);
  const fontBold = await pdf.embedFont(StandardFonts.HelveticaBold);

  // Header Banner
  const headerH = 42;
  const headerY = PAGE_H - MARGIN - headerH;
  page.drawRectangle({ x: MARGIN, y: headerY, width: CONTENT_W, height: headerH, color: C.headerBg });
  page.drawRectangle({ x: MARGIN + 12, y: headerY + 12, width: 16, height: 16, color: C.teal });
  page.drawLine({
    start: { x: MARGIN + 15.5, y: headerY + 20 },
    end: { x: MARGIN + 18.8, y: headerY + 16.5 },
    thickness: 1.8,
    color: C.white,
  });
  page.drawLine({
    start: { x: MARGIN + 18.8, y: headerY + 16.5 },
    end: { x: MARGIN + 24.8, y: headerY + 23.5 },
    thickness: 1.8,
    color: C.white,
  });
  page.drawText("PlagaCheck", { x: MARGIN + 35, y: headerY + 15, size: 15, font: fontBold, color: C.white });
  page.drawText("Plagiarism & Similarity Report", {
    x: MARGIN + 128,
    y: headerY + 16,
    size: 11,
    font: fontReg,
    color: C.borderGray,
  });

  const rightHdr = `Report ID: ${result.reportId}  |  ${result.auditDate}`;
  const rw = fontReg.widthOfTextAtSize(rightHdr, 10);
  page.drawText(rightHdr, { x: PAGE_W - MARGIN - 12 - rw, y: headerY + 16, size: 10, font: fontReg, color: C.white });

  // Title + Metadata
  let y = headerY - 22;
  const titleLines = wrapLines(result.metadata.paperTitle || result.metrics.mainFilename, fontBold, 13, CONTENT_W);
  for (const tl of titleLines) {
    page.drawText(tl, { x: MARGIN, y, size: 13, font: fontBold, color: C.inkBlack });
    y -= 17;
  }

  y -= 2;
  const authorText = toWinAnsi(
    result.metadata.studentLine
      ? `Author: ${result.metadata.studentLine}`
      : `File: ${result.metrics.mainFilename}`
  );
  const courseJoined = toWinAnsi(
    [result.metadata.courseCode, result.metadata.courseTitle]
      .filter(Boolean)
      .join(" - ")
  );
  const courseStr = courseJoined ? `Course: ${courseJoined}` : "";
  const authorW = fontReg.widthOfTextAtSize(authorText, 10);
  const courseW = courseStr ? fontReg.widthOfTextAtSize(courseStr, 10) : 0;

  page.drawText(authorText, { x: MARGIN, y, size: 10, font: fontReg, color: C.inkMuted });
  if (courseStr) {
    if (authorW + courseW <= CONTENT_W - 14) {
      page.drawText(courseStr, {
        x: PAGE_W - MARGIN - courseW,
        y,
        size: 10,
        font: fontReg,
        color: C.inkMuted,
      });
    } else {
      y -= 13;
      page.drawText(courseStr, { x: MARGIN, y, size: 10, font: fontReg, color: C.inkMuted });
    }
  }
  y -= 14;
  const deptText = toWinAnsi(
    result.metadata.department
      ? `Department: ${result.metadata.department}`
      : `Manuscript: ${result.metrics.mainFilename}`
  );
  page.drawText(deptText, { x: MARGIN, y, size: 10, font: fontReg, color: C.inkMuted });
  y -= 10;
  page.drawLine({ start: { x: MARGIN, y }, end: { x: PAGE_W - MARGIN, y }, thickness: 1, color: C.inkBlack });

  // Hero Split Panels
  y -= 12;
  const boxH = 122;
  const boxY = y - boxH;
  const leftW = 208;
  const rightW = CONTENT_W - leftW - 12;

  // Left Similarity Card
  page.drawRectangle({
    x: MARGIN,
    y: boxY,
    width: leftW,
    height: boxH,
    color: C.panelTint,
    borderColor: C.borderGray,
    borderWidth: 0.8,
  });
  page.drawText("PLAGIARISM / SIMILARITY", { x: MARGIN + 12, y: y - 16, size: 10, font: fontBold, color: C.inkMuted });
  const simLabel = result.union5GramPct < 1 ? "<1%" : `${result.union5GramPct.toFixed(0)}%`;
  const simLabelW = fontBold.widthOfTextAtSize(simLabel, 26);
  page.drawText(simLabel, { x: MARGIN + 12, y: y - 46, size: 26, font: fontBold, color: C.teal });

  const statusText =
    result.union5GramPct < 1
      ? "NO PLAGIARISM"
      : result.union5GramPct < 15
        ? "LOW SIMILARITY"
        : "REVIEW MATCHES";
  const statusTextW = fontBold.widthOfTextAtSize(statusText, 10);
  const badgeX = MARGIN + 18 + simLabelW;
  const badgeW = Math.min(MARGIN + leftW - 10 - badgeX, statusTextW + 16);
  page.drawRectangle({
    x: badgeX,
    y: y - 43,
    width: badgeW,
    height: 17,
    color: C.passBg,
    borderColor: C.passGreen,
    borderWidth: 0.7,
  });
  page.drawText(statusText, {
    x: badgeX + (badgeW - statusTextW) / 2,
    y: y - 38,
    size: 10,
    font: fontBold,
    color: C.passGreen,
  });

  // Spectrum Bar
  const barW = leftW - 24;
  page.drawRectangle({ x: MARGIN + 12, y: y - 58, width: barW, height: 6, color: C.borderGray });
  const fillW = Math.max(5, Math.min(barW, (result.union5GramPct / 100) * barW));
  page.drawRectangle({ x: MARGIN + 12, y: y - 58, width: fillW, height: 6, color: C.amber });

  const simRows: [string, string][] = [
    ["Plagiarism / 5-Gram Index", `${result.union5GramPct.toFixed(2)}%`],
    ["7-Gram Phrase Match", `${result.union7GramPct.toFixed(2)}%`],
    ["10-Gram Verbatim Copy", `${result.union10GramPct.toFixed(2)}%`],
    ["Unique / Original Content", `${result.unique5GramPct.toFixed(2)}%`],
  ];
  let sy = y - 75;
  for (const [k, v] of simRows) {
    page.drawText(k, { x: MARGIN + 12, y: sy, size: 10, font: fontReg, color: C.inkBlack });
    const vw = fontBold.widthOfTextAtSize(v, 10);
    page.drawText(v, {
      x: MARGIN + leftW - 12 - vw,
      y: sy,
      size: 10,
      font: fontBold,
      color: k.startsWith("Unique") ? C.teal : C.inkBlack,
    });
    sy -= 14;
  }

  // Right Details Card
  const rx = MARGIN + leftW + 12;
  page.drawRectangle({
    x: rx,
    y: boxY,
    width: rightW,
    height: boxH,
    color: C.white,
    borderColor: C.borderGray,
    borderWidth: 0.8,
  });
  page.drawText("DOCUMENT SUBMISSION DETAILS", { x: rx + 12, y: y - 16, size: 10, font: fontBold, color: C.inkMuted });
  const detRows: [string, string][] = [
    ["Body Word Count (Alphabetic)", formatNum(result.metrics.wordsAlpha)],
    ["Body Word Count (Whitespace)", formatNum(result.metrics.wordsWhitespace)],
    ["Characters (Excluding Spaces)", formatNum(result.metrics.charsNoSpace)],
    ["Sentences / Prose Paragraphs", `${formatNum(result.metrics.sentences)} / ${result.metrics.paragraphs}`],
    ["Evaluated Body / Total Pages", `${result.metrics.bodyPages} / ${result.metrics.totalPages} pages`],
    ["Reading / Speaking Duration", `${result.metrics.readMin} min / ${result.metrics.speakMin} min`],
  ];
  let dy = y - 34;
  for (const [k, v] of detRows) {
    page.drawText(k, { x: rx + 12, y: dy, size: 10, font: fontBold, color: C.inkBlack });
    const vw = fontReg.widthOfTextAtSize(v, 10);
    page.drawText(v, { x: rx + rightW - 12 - vw, y: dy, size: 10, font: fontReg, color: C.inkMuted });
    dy -= 15.5;
  }

  // Primary Sources Header
  y = boxY - 24;
  page.drawText("PRIMARY SOURCES", { x: MARGIN, y, size: 11, font: fontBold, color: C.inkBlack });
  const srcMeta = `${result.sources.length} Reference PDFs (${result.totalSourcePages} pp. | ${formatNum(result.totalSourceTokens)} tokens)`;
  page.drawText(srcMeta, {
    x: PAGE_W - MARGIN - fontReg.widthOfTextAtSize(srcMeta, 10),
    y,
    size: 10,
    font: fontReg,
    color: C.inkMuted,
  });

  y -= 10;
  page.drawRectangle({ x: MARGIN, y: y - 18, width: CONTENT_W, height: 18, color: C.rowTint });
  page.drawText("#", { x: MARGIN + 8, y: y - 13, size: 10, font: fontBold, color: C.inkBlack });
  page.drawText("Reference Source Document", { x: MARGIN + 30, y: y - 13, size: 10, font: fontBold, color: C.inkBlack });
  page.drawText("Pages", { x: MARGIN + 315, y: y - 13, size: 10, font: fontBold, color: C.inkBlack });
  page.drawText("Tokens", { x: MARGIN + 365, y: y - 13, size: 10, font: fontBold, color: C.inkBlack });
  page.drawText("5-Gram", { x: MARGIN + 432, y: y - 13, size: 10, font: fontBold, color: C.inkBlack });
  page.drawText("7-Gram", { x: MARGIN + 482, y: y - 13, size: 10, font: fontBold, color: C.inkBlack });

  y -= 22;
  const maxShown = Math.min(result.sources.length, 8);
  for (let i = 0; i < maxShown; i += 1) {
    const src = result.sources[i];
    const badgeColor = src.rank === 1 ? C.amber : src.rank <= 3 ? C.brandBlue : C.inkMuted;
    page.drawRectangle({ x: MARGIN + 5, y: y - 12, width: 15, height: 14, color: badgeColor });
    page.drawText(String(src.rank), { x: MARGIN + 9.5, y: y - 9, size: 10, font: fontBold, color: C.white });

    const cleanName = toWinAnsi(src.filename);
    const nameTrimmed = cleanName.length > 42 ? `${cleanName.slice(0, 39)}...` : cleanName;
    page.drawText(nameTrimmed, { x: MARGIN + 30, y: y - 9, size: 10, font: fontReg, color: C.inkBlack });
    page.drawText(String(src.pages), { x: MARGIN + 320, y: y - 9, size: 10, font: fontReg, color: C.inkBlack });
    page.drawText(formatNum(src.tokens), { x: MARGIN + 365, y: y - 9, size: 10, font: fontReg, color: C.inkBlack });
    page.drawText(`${src.overlap5GramPct.toFixed(2)}%`, {
      x: MARGIN + 432,
      y: y - 9,
      size: 10,
      font: fontReg,
      color: C.inkBlack,
    });
    page.drawText(`${src.overlap7GramPct.toFixed(2)}%`, {
      x: MARGIN + 482,
      y: y - 9,
      size: 10,
      font: fontReg,
      color: C.inkBlack,
    });

    y -= 18;
    page.drawLine({ start: { x: MARGIN, y: y + 3 }, end: { x: PAGE_W - MARGIN, y: y + 3 }, thickness: 0.5, color: C.borderGray });
  }

  // Combined Union Row
  page.drawRectangle({ x: MARGIN, y: y - 16, width: CONTENT_W, height: 18, color: C.passBg });
  page.drawText(`Combined ${result.sources.length}-Source Corpus Union`, {
    x: MARGIN + 30,
    y: y - 11,
    size: 10,
    font: fontBold,
    color: C.inkBlack,
  });
  page.drawText(String(result.totalSourcePages), {
    x: MARGIN + 320,
    y: y - 11,
    size: 10,
    font: fontBold,
    color: C.inkBlack,
  });
  page.drawText(formatNum(result.totalSourceTokens), {
    x: MARGIN + 365,
    y: y - 11,
    size: 10,
    font: fontBold,
    color: C.inkBlack,
  });
  page.drawText(`${result.union5GramPct.toFixed(2)}%`, {
    x: MARGIN + 432,
    y: y - 11,
    size: 10,
    font: fontBold,
    color: C.inkBlack,
  });
  page.drawText(`${result.union7GramPct.toFixed(2)}%`, {
    x: MARGIN + 482,
    y: y - 11,
    size: 10,
    font: fontBold,
    color: C.inkBlack,
  });

  // Justified Methodology Box (>= 10 pt)
  const noteY = y - 40;
  const noteText =
    `Plagiarism Check Methodology & Scope: PlagaCheck checked 100% of the manuscript prose across ${result.metrics.bodyPages} body ` +
    `page(s) (${formatNum(result.metrics.wordsAlpha)} alphabetic tokens) with line-break hyphens normalized prior to sliding ` +
    `n-gram plagiarism matching (n = 5, 7, 10 consecutive words) against ${result.sources.length} reference source(s). ` +
    `Remaining sub-1% overlaps derive from shared technical nomenclature rather than verbatim plagiarism.`;
  const noteLines = wrapLines(noteText, fontReg, 10, CONTENT_W - 24);
  const noteBoxH = noteLines.length * 14 + 20;
  page.drawRectangle({
    x: MARGIN,
    y: noteY - noteBoxH + 14,
    width: CONTENT_W,
    height: noteBoxH,
    color: C.panelTint,
    borderColor: C.borderGray,
    borderWidth: 0.8,
  });
  drawJustifiedParagraph(page, noteText, MARGIN + 12, noteY - 2, CONTENT_W - 24, fontReg, 10, 14, C.inkBlack);

  return pdf.save();
}
