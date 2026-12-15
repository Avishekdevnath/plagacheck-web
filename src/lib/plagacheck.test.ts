import { describe, expect, it } from "vitest";
import { PDFDocument } from "pdf-lib";
import { buildPlagaCheckPdf } from "./exportPdf";
import {
  computeManuscriptMetrics,
  computeNgramSet,
  DEMO_SAMPLE,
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

  it("exports a valid 1-page A4 PDF report via pdf-lib", async () => {
    const audit = runPlagaCheck(
      DEMO_SAMPLE.manuscript,
      DEMO_SAMPLE.sources,
      DEMO_SAMPLE.metadata
    );
    const bytes = await buildPlagaCheckPdf(audit);
    const loaded = await PDFDocument.load(bytes);
    expect(loaded.getPageCount()).toBe(1);
  });
});
