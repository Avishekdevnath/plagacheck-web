import type {
  ExtractedDocument,
  MatchSnippet,
  ManuscriptMetrics,
  PlagaCheckResult,
  ReportMetadata,
  SourceComparison,
} from "../types";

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

export function extractBodyPages(pagesText: string[], stopHeading: string): string[] {
  const marker = stopHeading.trim().toLowerCase();
  if (!marker) return pagesText;
  const kept: string[] = [];
  for (const page of pagesText) {
    if (page.toLowerCase().includes(marker)) {
      break;
    }
    kept.push(page);
  }
  return kept.length > 0 ? kept : pagesText;
}

export function computeManuscriptMetrics(
  doc: ExtractedDocument,
  stopHeading: string
): { metrics: ManuscriptMetrics; bodyTokens: string[] } {
  const bodyPagesList = extractBodyPages(doc.pagesText, stopHeading);
  const bodyText = bodyPagesList.join("\n");
  const bodyTokens = tokenize(bodyText);
  const wordsAlpha = bodyTokens.length;
  const wordsWhitespace = (bodyText.match(/\S+/g) ?? []).length;
  const charsNoSpace = bodyText.replace(/\s+/g, "").length;
  const sentences = bodyText
    .split(/[.!?]+(?:\s|$)/)
    .filter((s) => s.trim().length > 3).length;
  const paragraphs = Math.max(
    1,
    bodyText.split(/\n\s*\n/).filter((p) => p.trim().split(/\s+/).length > 6).length
  );

  return {
    bodyTokens,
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

export function inferPaperTitle(doc: ExtractedDocument): string {
  const firstPage = (doc.pagesText[0] ?? "").trim();
  const candidateLines = firstPage
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l.length >= 12 && l.length <= 160 && !/^(abstract|1\.|page\s*\d)/i.test(l));
  if (candidateLines.length > 0 && candidateLines[0].split(/\s+/).length >= 3) {
    return candidateLines[0];
  }
  return doc.filename.replace(/\.[^.]+$/, "").replace(/[_-]+/g, " ").trim();
}

export function runPlagaCheck(
  manuscript: ExtractedDocument,
  corpusDocs: ExtractedDocument[],
  metadata: ReportMetadata
): PlagaCheckResult {
  const { metrics, bodyTokens } = computeManuscriptMetrics(manuscript, metadata.stopHeading);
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
    for (const g of body5) {
      if (s5.has(g)) m5Count += 1;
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
          snippets.push({ phrase: g, sourceFilename: src.filename, lengthWords: 7 });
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
    (d) => d.sourceOrigin === "OpenAlex" || d.sourceOrigin === "Crossref"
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
