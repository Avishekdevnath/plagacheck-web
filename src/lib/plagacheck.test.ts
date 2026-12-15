import { describe, expect, it } from "vitest";
import { PDFDocument } from "pdf-lib";
import { buildPlagaCheckPdf } from "./exportPdf";
import { extractSearchQueries, reconstructOpenAlexAbstract } from "./onlineSources";
import {
  computeManuscriptMetrics,
  computeNgramSet,
  DEMO_SAMPLE,
  inferPaperTitle,
  runPlagaCheck,
  tokenize,
} from "./plagacheck";

describe("PlagaCheck client-side analyzer", () => {
  it("normalizes hyphenated line breaks and punctuation", () => {
    expect(tokenize("Brassinosteroids al-\nleviate abiotic STRESS 2026!")).toEqual([
      "brassinosteroids",
      "alleviate",
      "abiotic",
      "stress",
    ]);
  });

  it("stops scanning body pages once stopHeading appears", () => {
    const res = computeManuscriptMetrics(DEMO_SAMPLE.manuscript, "6. References");
    expect(res.metrics.bodyPages).toBe(1);
    expect(res.metrics.totalPages).toBe(2);
    expect(res.metrics.wordsAlpha).toBeGreaterThan(40);
  });

  it("computes exact 5-gram and 7-gram corpus overlap", () => {
    const target = {
      filename: "target.txt",
      kind: "text" as const,
      totalPages: 1,
      pagesText: ["alpha beta gamma delta epsilon one two three four five"],
    };
    const source = {
      filename: "ref.txt",
      kind: "text" as const,
      totalPages: 3,
      pagesText: ["alpha beta gamma delta epsilon zeta eta theta"],
    };
    const audit = runPlagaCheck(target, [source], DEMO_SAMPLE.metadata);
    expect(audit.sources).toHaveLength(1);
    expect(audit.union5GramPct).toBeCloseTo(100 / 6, 2);
    expect(audit.union7GramPct).toBe(0);
    expect(audit.unique5GramPct).toBeCloseTo(100 - 100 / 6, 2);
  });

  it("returns empty n-gram set when token count is below window", () => {
    expect(computeNgramSet(["one", "two"], 5).size).toBe(0);
  });

  it("exports a valid 1-page A4 PDF report via pdf-lib with Unicode titles sanitized", async () => {
    const unicodeMeta = {
      ...DEMO_SAMPLE.metadata,
      paperTitle: "Heat Tolerance – Meta‐Analysis & Yield (α‐amylase)",
      studentLine: "",
      courseCode: "",
      courseTitle: "",
      department: "",
    };
    const audit = runPlagaCheck(DEMO_SAMPLE.manuscript, DEMO_SAMPLE.sources, unicodeMeta);
    const bytes = await buildPlagaCheckPdf(audit);
    const loaded = await PDFDocument.load(bytes);
    expect(loaded.getPageCount()).toBe(1);
  });

  it("reconstructs OpenAlex inverted abstracts and extracts queries", () => {
    const abs = reconstructOpenAlexAbstract({
      Microgrids: [0],
      improve: [1],
      grid: [2],
      resilience: [3],
    });
    expect(abs).toBe("Microgrids improve grid resilience");
    const queries = extractSearchQueries(
      "Community microgrids combine solar generation and battery storage systems during severe outages.",
      "Community_Microgrids.pdf"
    );
    expect(queries.length).toBeGreaterThan(0);
    expect(inferPaperTitle(DEMO_SAMPLE.manuscript).length).toBeGreaterThan(3);
  });
});
