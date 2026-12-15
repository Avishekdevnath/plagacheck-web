import * as pdfjsLib from "pdfjs-dist";
import type { ExtractedDocument } from "../types";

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
    };
  }

  const buffer = await file.arrayBuffer();
  const loadingTask = pdfjsLib.getDocument({ data: buffer });
  const pdf = await loadingTask.promise;
  const pagesText: string[] = [];

  for (let i = 1; i <= pdf.numPages; i += 1) {
    const page = await pdf.getPage(i);
    const content = await page.getTextContent();
    const lines: string[] = [];
    let currentLine = "";

    for (const item of content.items) {
      if (!("str" in item)) continue;
      currentLine += item.str;
      if (item.hasEOL) {
        lines.push(currentLine.trimEnd());
        currentLine = "";
      } else {
        currentLine += " ";
      }
    }
    if (currentLine.trim()) {
      lines.push(currentLine.trim());
    }
    pagesText.push(lines.join("\n"));
    onProgress?.(i, pdf.numPages);
  }

  await pdf.destroy();

  return {
    filename: file.name,
    pagesText,
    totalPages: pdf.numPages,
    kind: "pdf",
  };
}
