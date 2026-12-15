import * as pdfjsLib from "pdfjs-dist";
import type { ExtractedDocument } from "../types";
import { reconstructPageLines, type PdfTextSpan } from "./plagacheck";

pdfjsLib.GlobalWorkerOptions.workerSrc = new URL(
  "pdfjs-dist/build/pdf.worker.min.mjs",
  import.meta.url
).toString();

/**
 * Extract per-page text from an uploaded PDF or plain-text file completely inside the browser.
 */
export async function extractDocumentFromFile(
  file: File,
  onProgress?: (page: number, total: number) => void
): Promise<ExtractedDocument> {
  const lower = file.name.toLowerCase();
  if (lower.endsWith(".txt") || lower.endsWith(".md") || lower.endsWith(".tex")) {
    const raw = await file.text();
    const pagesText = raw.split(/\f/).filter((chunk) => chunk.trim().length > 0);
    onProgress?.(1, 1);
    return {
      filename: file.name,
      pagesText: pagesText.length > 0 ? pagesText : [raw],
      totalPages: Math.max(1, pagesText.length),
      kind: "text",
      sourceOrigin: "uploaded",
    };
  }

  const buffer = await file.arrayBuffer();
  const loadingTask = pdfjsLib.getDocument({ data: buffer });
  const pdf = await loadingTask.promise;
  const pagesText: string[] = [];

  for (let i = 1; i <= pdf.numPages; i += 1) {
    const page = await pdf.getPage(i);
    const content = await page.getTextContent();
    const spans: PdfTextSpan[] = [];

    for (const item of content.items) {
      if (!("str" in item) || !item.str) continue;
      const tr = item.transform as number[];
      spans.push({
        str: item.str,
        x: tr[4] ?? 0,
        y: tr[5] ?? 0,
        w: Math.abs(item.width ?? 0),
        h: Math.abs(tr[3] ?? 11) || 11,
      });
    }

    pagesText.push(reconstructPageLines(spans));
    onProgress?.(i, pdf.numPages);
  }

  await pdf.destroy();

  return {
    filename: file.name,
    pagesText,
    totalPages: pdf.numPages,
    kind: "pdf",
    sourceOrigin: "uploaded",
  };
}
