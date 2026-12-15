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

export const DEMO_SAMPLE = {
  metadata: {
    courseCode: "HORT 513",
    courseTitle: "Growth Regulators in Horticulture",
    paperTitle:
      "The Role of Brassinosteroids in Mitigating Abiotic Stress in Horticultural Crops",
    studentLine: "Chandrima Devnath (Reg: 21-010462, Roll: 1063)",
    department: "Department of Horticulture, Sher-e-Bangla Agricultural University, Dhaka-1207",
    auditDate: "15-12-2026",
    stopHeading: "6. References",
  } satisfies ReportMetadata,
  manuscript: {
    filename: "Sample_Brassinosteroids_Excerpt.txt",
    kind: "text" as const,
    totalPages: 2,
    pagesText: [
      `1. Abstract
Horticultural crops frequently encounter acute soil salinity, moisture deficit, and thermal volatility during reproductive growth phases. Endogenous steroidal regulators known as brassinosteroids bind membrane kinase BRI1 and co-receptor BAK1 to trigger transcriptional reprogramming via BZR1 and BES1. Across field and greenhouse experiments, micromolar 24-epibrassinolide stabilizes photosystem II photochemistry, preserves carbon fixation, elevates proline osmoprotection, and stimulates superoxide dismutase, catalase, and ascorbate peroxidase detoxification loops.`,
      `2. Synthesis & Agronomic Prospects
Targeted hormone delivery through seed hormopriming and chitosan nanocarriers offers practical stress buffering across coastal saline belts and peri-urban vegetable tunnels. Rather than repeating primary tables verbatim, careful physiological comparison isolates optimal nanomolar dosing windows and context-dependent abscisic acid crosstalk.

6. References
Fariduddin et al. (2014). Brassinosteroids and abiotic stress.`,
    ],
  } satisfies ExtractedDocument,
  sources: [
    {
      filename: "Reference_A_Salinity_Physiology.txt",
      kind: "text" as const,
      totalPages: 12,
      pagesText: [
        "Soil salinity disrupts ionic homeostasis in vegetables. Exogenous application stimulates superoxide dismutase catalase and ascorbate peroxidase enzymes alongside proline accumulation to protect photosynthetic membranes under salt stress.",
      ],
    },
    {
      filename: "Reference_B_BR_Signaling_Review.txt",
      kind: "text" as const,
      totalPages: 18,
      pagesText: [
        "Upon hormone perception at the plasma membrane, brassinosteroid insensitive receptor kinase interacts with co-receptors to regulate downstream transcription factors controlling cell elongation and abiotic resilience.",
      ],
    },
  ] satisfies ExtractedDocument[],
};
