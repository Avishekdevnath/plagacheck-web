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

export function runPlagaCheck(
  manuscript: ExtractedDocument,
  corpusDocs: ExtractedDocument[],
  metadata: ReportMetadata
): PlagaCheckResult {
  if (corpusDocs.length === 0) {
    throw new Error("At least one reference source document is required.");
  }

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
    courseCode: "AGRI 412",
    courseTitle: "Crop Stress Physiology",
    paperTitle:
      "Physiological Responses and Antioxidant Defense Mechanisms Under Heat Stress in Crops",
    studentLine: "John Doe (ID: 2026-0042, Roll: 101)",
    department: "Department of Plant Sciences, State Agricultural University",
    auditDate: "15-12-2026",
    stopHeading: "6. References",
  } satisfies ReportMetadata,
  manuscript: {
    filename: "Sample_Heat_Stress_Manuscript.txt",
    kind: "text" as const,
    totalPages: 2,
    pagesText: [
      `1. Abstract
Elevated ambient temperatures during reproductive development impair pollen viability, disrupt thylakoid electron transport, and depress harvest index across temperate and tropical crops. Plants counteract thermal injury by synthesizing heat shock proteins, accumulating compatible osmolytes such as proline and glycine betaine, and upregulating superoxide dismutase, catalase, and ascorbate peroxidase detoxification cycles.`,
      `2. Synthesis & Field Management
Agronomic mitigation combines heat-tolerant cultivar selection with targeted foliar osmoprotectants and deficit irrigation scheduling during anthesis. Synthesizing multi-location trial results highlights threshold canopy temperatures above which enzymatic antioxidant protection declines rapidly.

6. References
Sample Reference Study (2024). Crop thermal tolerance and antioxidant defense.`,
    ],
  } satisfies ExtractedDocument,
  sources: [
    {
      filename: "Reference_A_Thermal_Physiology.txt",
      kind: "text" as const,
      totalPages: 14,
      pagesText: [
        "High temperature injury triggers membrane lipid peroxidation. Exogenous application stimulates superoxide dismutase catalase and ascorbate peroxidase activity alongside proline accumulation to protect photosynthetic membranes under heat stress.",
      ],
    },
    {
      filename: "Reference_B_Canopy_Adaptation.txt",
      kind: "text" as const,
      totalPages: 16,
      pagesText: [
        "Heat shock transcription factors regulate downstream chaperone proteins controlling pollen germination, membrane stability, and cellular homeostasis during episodic heat waves.",
      ],
    },
  ] satisfies ExtractedDocument[],
};
