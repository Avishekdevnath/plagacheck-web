import type {
  ExtractedDocument,
  MatchSnippet,
  ManuscriptMetrics,
  PlagaCheckResult,
  ReportMetadata,
  SourceComparison,
} from "../types";

export interface PdfTextSpan {
  str: string;
  x: number;
  y: number;
  w: number;
  h: number;
}

interface LineBucket {
  y: number;
  h: number;
  spans: PdfTextSpan[];
}

/**
 * Reconstruct spatially ordered lines with column (`\t`) and paragraph (`\n\n`) breaks.
 */
export function reconstructPageLines(spans: PdfTextSpan[]): string {
  if (spans.length === 0) return "";
  const sorted = [...spans].sort((a, b) => b.y - a.y || a.x - b.x);
  const buckets: LineBucket[] = [];

  for (const sp of sorted) {
    if (!sp.str.trim()) continue;
    const match = buckets.find((b) => Math.abs(b.y - sp.y) <= 3.0);
    if (match) {
      match.spans.push(sp);
      match.h = Math.max(match.h, sp.h);
    } else {
      buckets.push({ y: sp.y, h: sp.h, spans: [sp] });
    }
  }

  buckets.sort((a, b) => b.y - a.y);

  const output: string[] = [];
  for (let i = 0; i < buckets.length; i += 1) {
    const b = buckets[i];
    b.spans.sort((a, bSpan) => a.x - bSpan.x);
    let lineText = "";
    let prevEnd = 0;

    for (let j = 0; j < b.spans.length; j += 1) {
      const s = b.spans[j];
      if (j === 0) {
        lineText = s.str;
      } else {
        const gap = s.x - prevEnd;
        if (gap > Math.max(24, b.h * 2.1)) {
          lineText += `\t${s.str}`;
        } else if (gap > b.h * 0.14 && !lineText.endsWith(" ") && !s.str.startsWith(" ")) {
          lineText += ` ${s.str}`;
        } else {
          lineText += s.str;
        }
      }
      prevEnd = Math.max(prevEnd, s.x + Math.max(s.w, s.str.length * b.h * 0.45));
    }

    const cleaned = lineText.trim();
    if (!cleaned) continue;

    if (output.length > 0 && i > 0) {
      const prev = buckets[i - 1];
      const dy = prev.y - b.y;
      const lineH = Math.max(10, Math.min(prev.h, b.h));
      output.push(dy > lineH * 1.48 ? `\n\n${cleaned}` : `\n${cleaned}`);
    } else {
      output.push(cleaned);
    }
  }

  return output.join("");
}

/**
 * Normalize line-break hyphenation and extract lowercase alphabetic tokens.
 */
export function tokenize(text: string): string[] {
  const normalized = text.replace(/-\s+/g, "");
  const matches = normalized.toLowerCase().match(/[a-z]+/g);
  return matches ?? [];
}

/**
 * Build a deduplicated set of stringified n-grams (`"w1 w2 ... wn"`) for fast O(1) lookup.
 */
export function computeNgramSet(tokens: string[], n: number): Set<string> {
  const out = new Set<string>();
  if (n <= 0 || tokens.length < n) return out;
  for (let i = 0; i <= tokens.length - n; i += 1) {
    out.add(tokens.slice(i, i + n).join(" "));
  }
  return out;
}

/**
 * Build ordered sliding n-grams preserving multiplicity in the target document.
 */
export function slidingNgrams(tokens: string[], n: number): string[] {
  if (n <= 0 || tokens.length < n) return [];
  const res: string[] = [];
  for (let i = 0; i <= tokens.length - n; i += 1) {
    res.push(tokens.slice(i, i + n).join(" "));
  }
  return res;
}

function isCoverPage(text: string): boolean {
  const lower = text.toLowerCase();
  const signals = [
    lower.includes("submitted by"),
    lower.includes("submitted to"),
    lower.includes("course code"),
    lower.includes("course title"),
    lower.includes("assignment title"),
    lower.includes("registration no"),
  ].filter(Boolean).length;
  return signals >= 2;
}

function isTocPage(text: string): boolean {
  const firstLines = text
    .split(/\r?\n/)
    .slice(0, 6)
    .join(" ")
    .toLowerCase();
  return /\b(table of contents|contents)\b/.test(firstLines);
}

/**
 * Exclude leading Cover/TOC front-matter and trailing bibliography pages starting at stopHeading.
 */
export function extractBodyPages(pagesText: string[], stopHeading: string): string[] {
  let startIdx = 0;
  while (startIdx < pagesText.length && startIdx < 3) {
    const p = pagesText[startIdx];
    if (isCoverPage(p) || isTocPage(p)) {
      startIdx += 1;
    } else {
      break;
    }
  }
  if (startIdx >= pagesText.length) startIdx = 0;

  const marker = stopHeading.trim().toLowerCase().replace(/\s+/g, " ");
  const kept: string[] = [];
  for (let i = startIdx; i < pagesText.length; i += 1) {
    const page = pagesText[i];
    if (marker) {
      const normalizedLines = page
        .split(/\r?\n/)
        .map((l) => l.replace(/\t/g, " ").replace(/\s+/g, " ").trim().toLowerCase());
      if (normalizedLines.some((l) => l === marker || l.startsWith(`${marker} `))) {
        break;
      }
    }
    kept.push(page);
  }
  return kept.length > 0 ? kept : pagesText;
}

function toSmartTitleCase(text: string): string {
  const letters = text.replace(/[^a-zA-Z]/g, "");
  if (!letters || letters !== letters.toUpperCase()) return text;
  const minor = new Set(["a", "an", "and", "as", "at", "by", "for", "in", "of", "on", "or", "the", "to"]);
  return text
    .toLowerCase()
    .split(/\s+/)
    .map((w, idx) => (idx > 0 && minor.has(w) ? w : w.charAt(0).toUpperCase() + w.slice(1)))
    .join(" ");
}

/**
 * Dynamically extract paper title, course, student details, and department from front matter.
 */
export function extractDocumentMetadata(
  doc: ExtractedDocument,
  fallbackDate: string,
  stopHeading = "6. References"
): ReportMetadata {
  const page1 = doc.pagesText[0] ?? "";
  const cover = isCoverPage(page1);
  const rawLines = page1.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);

  // Split 2-column lines (`left \t right`) so Submitted to / Submitted by never interleave
  const leftLines: string[] = [];
  const rightLines: string[] = [];
  const flatLines: string[] = [];

  for (const line of rawLines) {
    if (line.includes("\t")) {
      const parts = line.split("\t").map((p) => p.trim());
      if (parts[0]) leftLines.push(parts[0]);
      if (parts[1]) rightLines.push(parts[1]);
      flatLines.push(parts.join(" "));
    } else {
      flatLines.push(line);
      leftLines.push(line);
      rightLines.push(line);
    }
  }

  let courseCode = "";
  let courseTitle = "";
  let paperTitle = "";
  let studentLine = "";
  let department = "";

  for (const l of flatLines) {
    const cc = l.match(/Course\s*Code\s*[:\-]\s*(.+)$/i);
    if (cc && !courseCode) courseCode = cc[1].trim();
    const ct = l.match(/Course\s*Title\s*[:\-]\s*(.+)$/i);
    if (ct && !courseTitle) courseTitle = ct[1].trim();
  }

  // Extract Assignment Title spanning up to next heading/field
  for (let i = 0; i < flatLines.length; i += 1) {
    const m = flatLines[i].match(/^Assignment\s*Title\s*[:\-]\s*(.+)$/i);
    if (m) {
      const parts = [m[1].trim()];
      for (let j = i + 1; j < flatLines.length; j += 1) {
        if (/^(Submitted|Course|Registration|Roll|Department)\b/i.test(flatLines[j])) break;
        parts.push(flatLines[j]);
        if (parts.join(" ").length > 180) break;
      }
      paperTitle = toSmartTitleCase(parts.join(" ").replace(/\s+/g, " ").trim());
      break;
    }
  }

  // Fallback for ASSIGNMENT -> TITLE -> Course Title style cover pages
  if (!paperTitle && cover) {
    const assignIdx = flatLines.findIndex((l) => /^ASSIGNMENT$/i.test(l));
    if (assignIdx >= 0) {
      const titleParts: string[] = [];
      for (let j = assignIdx + 1; j < flatLines.length; j += 1) {
        if (/^(Course\s*(Title|Code)|Submitted)/i.test(flatLines[j])) break;
        titleParts.push(flatLines[j]);
      }
      if (titleParts.length > 0) {
        paperTitle = toSmartTitleCase(titleParts.join(" ").trim());
      }
    }
  }

  // Parse Submitted by block from either right column or sequential lines
  const searchBlocks = [rightLines, flatLines];
  for (const col of searchBlocks) {
    const idx = col.findIndex((l) => /^Submitted\s*by\s*[:\-]?$/i.test(l));
    if (idx < 0) continue;
    let name = "";
    let reg = "";
    let roll = "";
    for (let j = idx + 1; j < col.length; j += 1) {
      const line = col[j];
      if (/^Submitted\s*to\s*[:\-]?$/i.test(line)) break;
      const regM = line.match(/Registration\s*(?:No)?\s*[:\-]\s*([A-Za-z0-9-]+)/i);
      if (regM) {
        reg = regM[1].trim();
        continue;
      }
      const rollM = line.match(/Roll\s*(?:No)?\s*[:\-]\s*([A-Za-z0-9-]+)/i);
      if (rollM) {
        roll = rollM[1].trim();
        continue;
      }
      if (
        !name &&
        !/^(MS|Session|Level|Department|Student|Sher-e|Dhaka|Jul|January|July)/i.test(line)
      ) {
        name = line.replace(/\s+/g, " ").trim();
      }
    }
    if (name) {
      const ids = [reg ? `Reg: ${reg}` : "", roll ? `Roll: ${roll}` : ""].filter(Boolean);
      studentLine = ids.length > 0 ? `${name} (${ids.join(", ")})` : name;
      break;
    }
  }

  // Department & University extraction
  const deptMatch = flatLines.find((l) => /^Department\s+of\s+/i.test(l));
  const uniMatch = flatLines.find(
    (l) => /University/i.test(l) && !/Course|Assignment/i.test(l)
  );
  if (deptMatch && uniMatch) {
    department = `${deptMatch.replace(/,+$/, "")}, ${uniMatch.replace(/,+$/, "")}`;
  } else if (deptMatch) {
    department = deptMatch;
  } else if (uniMatch) {
    department = uniMatch;
  }

  if (!paperTitle) {
    paperTitle = inferPaperTitle(doc, cover);
  }

  return {
    courseCode,
    courseTitle,
    paperTitle,
    studentLine,
    department,
    auditDate: fallbackDate,
    stopHeading,
  };
}

export function inferPaperTitle(doc: ExtractedDocument, skipPage1 = false): string {
  const startIdx = skipPage1 && doc.pagesText.length > 1 ? 1 : 0;
  for (let i = startIdx; i < Math.min(doc.pagesText.length, 4); i += 1) {
    const pg = doc.pagesText[i] ?? "";
    if (isTocPage(pg)) continue;
    const candidateLines = pg
      .split(/\r?\n/)
      .map((l) => l.replace(/\t/g, " ").trim())
      .filter(
        (l) =>
          l.length >= 12 &&
          l.length <= 180 &&
          !/^(abstract|1\.|page\s*\d|table\s*of\s*contents|sher-e-bangla|dhaka|department\s+of)/i.test(
            l
          )
      );
    if (candidateLines.length > 0 && candidateLines[0].split(/\s+/).length >= 3) {
      return toSmartTitleCase(candidateLines[0]);
    }
  }
  return doc.filename.replace(/\.[^.]+$/, "").replace(/[_-]+/g, " ").trim();
}

export function computeManuscriptMetrics(
  doc: ExtractedDocument,
  stopHeading: string
): { metrics: ManuscriptMetrics; bodyTokens: string[]; bodySentenceList: string[] } {
  const bodyPagesList = extractBodyPages(doc.pagesText, stopHeading);
  const bodyText = bodyPagesList.join("\n").replace(/\t/g, " ");
  const bodyTokens = tokenize(bodyText);
  const wordsAlpha = bodyTokens.length;
  const wordsWhitespace = (bodyText.match(/\S+/g) ?? []).length;
  const charsNoSpace = bodyText.replace(/\s+/g, "").length;
  const bodySentenceList = bodyText
    .replace(/\r?\n+/g, " ")
    .split(/(?<=[.!?])\s+/)
    .map((s) => s.trim())
    .filter((s) => s.length > 3);
  const sentences = bodySentenceList.length;

  const paragraphBlocks = bodyText
    .split(/\n\s*\n/)
    .map((p) => p.trim())
    .filter((p) => {
      const wc = p.split(/\s+/).length;
      return wc >= 10 && !/^(Table|Figure)\s+\d+/i.test(p);
    });

  const paragraphs = Math.max(1, paragraphBlocks.length);

  return {
    bodyTokens,
    bodySentenceList,
    metrics: {
      mainFilename: doc.filename,
      totalPages: doc.totalPages,
      bodyPages: bodyPagesList.length,
      wordsAlpha,
      wordsWhitespace,
      charsNoSpace,
      sentences,
      paragraphs,
      readMin: Math.ceil(wordsAlpha / 200),
      speakMin: Math.ceil(wordsAlpha / 130),
    },
  };
}

function deterministicReportId(seed: string): string {
  let hash = 2166136261;
  for (let i = 0; i < seed.length; i += 1) {
    hash ^= seed.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return `PC-${(hash >>> 0).toString(16).toUpperCase().padStart(6, "0").slice(0, 6)}`;
}

function findSentenceForPhrase(sentences: string[], phrase: string): string {
  const hit = sentences.find((s) => tokenize(s).join(" ").includes(phrase));
  return hit ?? "";
}

export function runPlagaCheck(
  manuscript: ExtractedDocument,
  corpusDocs: ExtractedDocument[],
  metadata: ReportMetadata
): PlagaCheckResult {
  const { metrics, bodyTokens, bodySentenceList } = computeManuscriptMetrics(
    manuscript,
    metadata.stopHeading
  );
  const body5 = slidingNgrams(bodyTokens, 5);
  const body7 = slidingNgrams(bodyTokens, 7);
  const body10 = slidingNgrams(bodyTokens, 10);

  const union5 = new Set<string>();
  const union7 = new Set<string>();
  const union10 = new Set<string>();

  const rawSources: Omit<SourceComparison, "rank">[] = [];
  const snippets: MatchSnippet[] = [];
  const seenPhrases = new Set<string>();

  for (const src of corpusDocs) {
    const stok = tokenize(src.pagesText.join("\n"));
    const s5 = computeNgramSet(stok, 5);
    const s7 = computeNgramSet(stok, 7);
    const s10 = computeNgramSet(stok, 10);

    for (const g of s5) union5.add(g);
    for (const g of s7) union7.add(g);
    for (const g of s10) union10.add(g);

    let m5Count = 0;
    const matched5Grams: string[] = [];
    for (const g of body5) {
      if (s5.has(g)) {
        m5Count += 1;
        if (matched5Grams.length < 8 && !matched5Grams.includes(g)) {
          matched5Grams.push(g);
        }
      }
    }

    let m7Count = 0;
    const matched7Grams: string[] = [];
    for (const g of body7) {
      if (s7.has(g)) {
        m7Count += 1;
        if (matched7Grams.length < 15 && !matched7Grams.includes(g)) {
          matched7Grams.push(g);
        }
        if (!seenPhrases.has(g) && snippets.length < 25) {
          seenPhrases.add(g);
          snippets.push({
            phrase: g,
            sourceFilename: src.filename,
            sentence: findSentenceForPhrase(bodySentenceList, g),
            lengthWords: 7,
          });
        }
      }
    }

    if (matched7Grams.length === 0) {
      for (const g5 of matched5Grams) {
        const key5 = `${src.filename}:${g5}`;
        if (!seenPhrases.has(key5) && snippets.length < 25) {
          seenPhrases.add(key5);
          snippets.push({
            phrase: g5,
            sourceFilename: src.filename,
            sentence: findSentenceForPhrase(bodySentenceList, g5),
            lengthWords: 5,
          });
        }
      }
    }

    const overlap5GramPct = (m5Count / Math.max(1, body5.length)) * 100;
    const overlap7GramPct = (m7Count / Math.max(1, body7.length)) * 100;

    rawSources.push({
      filename: src.filename,
      pages: src.totalPages,
      tokens: stok.length,
      overlap5GramPct,
      overlap7GramPct,
      matched7Grams,
      url: src.url,
      sourceOrigin: src.sourceOrigin ?? "uploaded",
    });
  }

  rawSources.sort(
    (a, b) =>
      b.overlap5GramPct - a.overlap5GramPct ||
      b.overlap7GramPct - a.overlap7GramPct ||
      b.tokens - a.tokens
  );

  const sources: SourceComparison[] = rawSources.map((item, idx) => ({
    rank: idx + 1,
    ...item,
  }));

  let u5Count = 0;
  for (const g of body5) if (union5.has(g)) u5Count += 1;
  let u7Count = 0;
  for (const g of body7) if (union7.has(g)) u7Count += 1;
  let u10Count = 0;
  for (const g of body10) if (union10.has(g)) u10Count += 1;

  const union5GramPct = (u5Count / Math.max(1, body5.length)) * 100;
  const union7GramPct = (u7Count / Math.max(1, body7.length)) * 100;
  const union10GramPct = (u10Count / Math.max(1, body10.length)) * 100;

  const onlineCheckedCount = corpusDocs.filter(
    (d) =>
      d.sourceOrigin === "OpenAlex" ||
      d.sourceOrigin === "Crossref" ||
      d.sourceOrigin === "Wikipedia"
  ).length;
  const uploadedCheckedCount = corpusDocs.length - onlineCheckedCount;

  return {
    reportId: deterministicReportId(`${manuscript.filename}:${metrics.wordsAlpha}`),
    auditDate: metadata.auditDate,
    metadata,
    metrics,
    sources,
    totalSourcePages: sources.reduce((acc, s) => acc + s.pages, 0),
    totalSourceTokens: sources.reduce((acc, s) => acc + s.tokens, 0),
    union5GramPct,
    union7GramPct,
    union10GramPct,
    unique5GramPct: Math.max(0, 100 - union5GramPct),
    unique7GramPct: Math.max(0, 100 - union7GramPct),
    matchSnippets: snippets,
    onlineCheckedCount,
    uploadedCheckedCount,
  };
}

export const EMPTY_METADATA: ReportMetadata = {
  courseCode: "",
  courseTitle: "",
  paperTitle: "",
  studentLine: "",
  department: "",
  auditDate: new Date().toLocaleDateString("en-GB").replace(/\//g, "-"),
  stopHeading: "6. References",
};

export const DEMO_SAMPLE = {
  metadata: {
    courseCode: "DEMO 101",
    courseTitle: "Academic Writing & Research Methods",
    paperTitle:
      "Community Microgrids and Grid Resilience: A Sample Review Paper",
    studentLine: "John Doe (ID: 0000-0001)",
    department: "Department of Engineering, Sample University",
    auditDate: "15-12-2026",
    stopHeading: "6. References",
  } satisfies ReportMetadata,
  manuscript: {
    filename: "sample_paper.txt",
    kind: "text" as const,
    totalPages: 2,
    pagesText: [
      `1. Abstract
Decentralized community microgrids combine rooftop solar generation, lithium battery storage, and automated islanding relays to maintain critical power during severe storm outages. By coordinating inverter frequency droop and demand-response scheduling across neighboring buildings, localized feeders reduce peak transformer load and shorten post-disturbance recovery delays across municipal districts.`,
      `2. Synthesis & System Integration
Standardized IEEE interconnection protocols allow distributed energy resources to synchronize cleanly with utility distribution lines while isolating faults within milliseconds during voltage sags. Further cost reductions in bidirectional solid-state switchgear continue to expand adoption among hospitals and public campuses.

6. References
Sample Author (2024). Distributed microgrid architecture and resilience.`,
    ],
  } satisfies ExtractedDocument,
  sources: [
    {
      filename: "sample_source_1.txt",
      kind: "text" as const,
      totalPages: 12,
      pagesText: [
        "Distribution feeders experience high stress during extreme storms. Automated islanding relays help coordinate inverter frequency droop and demand response across neighboring municipal buildings.",
      ],
    },
    {
      filename: "sample_source_2.txt",
      kind: "text" as const,
      totalPages: 15,
      pagesText: [
        "Bidirectional switchgear and standardized interconnection rules allow solar storage installations to isolate faults reliably without disrupting adjacent utility feeders.",
      ],
    },
  ] satisfies ExtractedDocument[],
};
