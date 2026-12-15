import type { ExtractedDocument } from "../types";

interface OpenAlexWork {
  id?: string;
  doi?: string | null;
  display_name?: string | null;
  publication_year?: number | null;
  abstract_inverted_index?: Record<string, number[]> | null;
}

interface CrossrefItem {
  DOI?: string;
  title?: string[];
  abstract?: string;
  published?: { "date-parts"?: number[][] };
}

interface WikiSearchItem {
  pageid: number;
  title: string;
}

/**
 * Reconstruct plain abstract text from OpenAlex's word-position inverted index.
 */
export function reconstructOpenAlexAbstract(
  invertedIndex: Record<string, number[]> | null | undefined
): string {
  if (!invertedIndex) return "";
  const slots: string[] = [];
  for (const [word, positions] of Object.entries(invertedIndex)) {
    for (const pos of positions) {
      slots[pos] = word;
    }
  }
  return slots.filter(Boolean).join(" ");
}

function stripXmlTags(raw: string): string {
  return raw.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
}

/**
 * Sample high-signal search queries spread across the manuscript body without sending the full paper.
 */
export function extractSearchQueries(bodyText: string, titleHint?: string): string[] {
  const queries: string[] = [];
  const cleanTitle = (titleHint ?? "").replace(/[_-]+/g, " ").replace(/\.[^.]+$/, "").trim();
  if (cleanTitle.split(/\s+/).length >= 3) {
    queries.push(cleanTitle.slice(0, 140));
  }

  const sentences = bodyText
    .replace(/\s+/g, " ")
    .split(/(?<=[.!?])\s+/)
    .map((s) => s.trim())
    .filter((s) => {
      const wc = s.split(/\s+/).length;
      return wc >= 10 && wc <= 45 && !/^abstract|keywords|table|figure/i.test(s);
    });

  if (sentences.length > 0) {
    const idxs = [0, Math.floor(sentences.length * 0.35), Math.floor(sentences.length * 0.7)];
    for (const idx of idxs) {
      const s = sentences[idx];
      if (!s) continue;
      const words = s
        .replace(/[^a-zA-Z0-9\s-]/g, " ")
        .split(/\s+/)
        .filter((w) => w.length >= 4)
        .slice(0, 10)
        .join(" ");
      if (words && !queries.includes(words)) {
        queries.push(words);
      }
    }
  }

  return queries.slice(0, 4);
}

async function queryOpenAlex(query: string): Promise<ExtractedDocument[]> {
  const url =
    `https://api.openalex.org/works?search=${encodeURIComponent(query)}` +
    `&filter=has_abstract:true&per-page=5` +
    `&select=id,doi,display_name,publication_year,abstract_inverted_index`;

  const resp = await fetch(url, { signal: AbortSignal.timeout(9000) });
  if (!resp.ok) return [];
  const json = (await resp.json()) as { results?: OpenAlexWork[] };
  const out: ExtractedDocument[] = [];

  for (const w of json.results ?? []) {
    const title = (w.display_name ?? "").trim();
    const abs = reconstructOpenAlexAbstract(w.abstract_inverted_index);
    if (!title || abs.length < 40) continue;
    const yr = w.publication_year ? ` (${w.publication_year})` : "";
    const doiUrl = w.doi ?? (w.id && w.id.startsWith("https://") ? w.id : undefined);
    out.push({
      filename: `${title}${yr}`,
      pagesText: [`${title}\n${abs}`],
      totalPages: 1,
      kind: "text",
      url: doiUrl ?? undefined,
      sourceOrigin: "OpenAlex",
    });
  }
  return out;
}

async function queryCrossref(query: string): Promise<ExtractedDocument[]> {
  const url =
    `https://api.crossref.org/works?query=${encodeURIComponent(query)}` +
    `&rows=4&mailto=plagacheck@users.noreply.github.com`;
  const resp = await fetch(url, { signal: AbortSignal.timeout(9000) });
  if (!resp.ok) return [];
  const json = (await resp.json()) as { message?: { items?: CrossrefItem[] } };
  const out: ExtractedDocument[] = [];

  for (const item of json.message?.items ?? []) {
    const title = (item.title?.[0] ?? "").trim();
    const abs = stripXmlTags(item.abstract ?? "");
    if (!title || abs.length < 40) continue;
    const yr = item.published?.["date-parts"]?.[0]?.[0];
    const yrLabel = yr ? ` (${yr})` : "";
    const doiUrl = item.DOI ? `https://doi.org/${item.DOI}` : undefined;
    out.push({
      filename: `${title}${yrLabel}`,
      pagesText: [`${title}\n${abs}`],
      totalPages: 1,
      kind: "text",
      url: doiUrl,
      sourceOrigin: "Crossref",
    });
  }
  return out;
}

async function queryWikipediaFullText(query: string): Promise<ExtractedDocument[]> {
  const searchUrl =
    `https://en.wikipedia.org/w/api.php?action=query&list=search` +
    `&srsearch=${encodeURIComponent(query.slice(0, 100))}&srlimit=2&format=json&origin=*`;
  const searchResp = await fetch(searchUrl, { signal: AbortSignal.timeout(7000) });
  if (!searchResp.ok) return [];
  const searchJson = (await searchResp.json()) as {
    query?: { search?: WikiSearchItem[] };
  };
  const hits = searchJson.query?.search ?? [];
  if (hits.length === 0) return [];

  // Fetch individual full-text extract per page (MediaWiki returns full body only with exlimit=1/single page)
  const docs = await Promise.all(
    hits.slice(0, 2).map(async (hit) => {
      const extUrl =
        `https://en.wikipedia.org/w/api.php?action=query&pageids=${hit.pageid}` +
        `&prop=extracts&explaintext=1&format=json&origin=*`;
      const extResp = await fetch(extUrl, { signal: AbortSignal.timeout(7000) });
      if (!extResp.ok) return null;
      const extJson = (await extResp.json()) as {
        query?: { pages?: Record<string, { title?: string; extract?: string }> };
      };
      const pg = extJson.query?.pages?.[String(hit.pageid)];
      const extract = (pg?.extract ?? "").trim();
      const title = (pg?.title ?? hit.title).trim();
      if (!title || extract.length < 100) return null;
      const doc: ExtractedDocument = {
        filename: `${title} — Wikipedia`,
        pagesText: [`${title}\n${extract}`],
        totalPages: 1,
        kind: "text",
        url: `https://en.wikipedia.org/wiki/${encodeURIComponent(title.replace(/\s+/g, "_"))}`,
        sourceOrigin: "Wikipedia",
      };
      return doc;
    })
  );

  return docs.filter((d): d is ExtractedDocument => d !== null);
}

/**
 * Automatically search OpenAlex, Crossref, and Wikipedia full-text articles in browser.
 */
export async function fetchOnlineScholarlySources(
  bodyText: string,
  titleHint?: string,
  onProgress?: (msg: string) => void
): Promise<{ docs: ExtractedDocument[]; warnings: string[] }> {
  const queries = extractSearchQueries(bodyText, titleHint);
  if (queries.length === 0) {
    return { docs: [], warnings: ["Could not extract search keywords from manuscript."] };
  }

  onProgress?.(`Checking OpenAlex, Crossref & Wikipedia (${queries.length} sampled queries)...`);
  const openAlexTasks = queries.map((q) =>
    queryOpenAlex(q).catch(() => [] as ExtractedDocument[])
  );
  const wikiTasks = queries.slice(0, 2).map((q) =>
    queryWikipediaFullText(q).catch(() => [] as ExtractedDocument[])
  );

  // Limit Crossref queries and run sequentially on polite pool to avoid 429 burst limits
  const crossrefResults: ExtractedDocument[][] = [];
  for (const q of queries.slice(0, 2)) {
    crossrefResults.push(await queryCrossref(q).catch(() => [] as ExtractedDocument[]));
  }

  const [oaBatches, wikiBatches] = await Promise.all([
    Promise.all(openAlexTasks),
    Promise.all(wikiTasks),
  ]);

  const dedupByOrigin = (batches: ExtractedDocument[][], limit: number): ExtractedDocument[] => {
    const map = new Map<string, ExtractedDocument>();
    for (const list of batches) {
      for (const doc of list) {
        const key = (doc.url ?? doc.filename).toLowerCase();
        if (!map.has(key)) map.set(key, doc);
        if (map.size >= limit) return Array.from(map.values());
      }
    }
    return Array.from(map.values());
  };

  // Reserve slots across OpenAlex, Wikipedia full text, and Crossref so no single provider starves the pool
  const oaDocs = dedupByOrigin(oaBatches, 10);
  const wikiDocs = dedupByOrigin(wikiBatches, 4);
  const crDocs = dedupByOrigin(crossrefResults, 4);

  const docs: ExtractedDocument[] = [];
  const seen = new Set<string>();
  for (const doc of [...oaDocs, ...wikiDocs, ...crDocs]) {
    const key = (doc.url ?? doc.filename).toLowerCase();
    if (!seen.has(key)) {
      seen.add(key);
      docs.push(doc);
    }
  }
  const warnings: string[] = [];
  if (docs.length === 0) {
    warnings.push(
      "Online literature lookup returned 0 reachable sources (offline or rate-limited). Showing document integrity metrics."
    );
  }
  return { docs, warnings };
}
