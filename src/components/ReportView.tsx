import { useState } from "react";
import { Download, Printer } from "lucide-react";
import type { PlagaCheckResult } from "../types";

interface ReportViewProps {
  result: PlagaCheckResult;
  isDemo: boolean;
  onDownloadPdf: () => Promise<void>;
  exporting: boolean;
}

export function ReportView({ result, isDemo, onDownloadPdf, exporting }: ReportViewProps) {
  const [selectedSource, setSelectedSource] = useState<string | null>(null);

  const simLabel =
    result.union5GramPct < 1 ? "<1%" : `${result.union5GramPct.toFixed(0)}%`;
  const simBarPct = Math.max(3, Math.min(100, result.union5GramPct));
  const statusLabel =
    result.union5GramPct < 1
      ? "NO PLAGIARISM FOUND"
      : result.union5GramPct < 15
        ? "LOW SIMILARITY"
        : "REVIEW MATCHES";

  const activeSnippets = selectedSource
    ? result.matchSnippets.filter((s) => s.sourceFilename === selectedSource)
    : result.matchSnippets;

  return (
    <section aria-label="PlagaCheck Similarity Report">
      <div className="report-toolbar">
        <div className="report-toolbar-note">
          {isDemo
            ? "Showing built-in sample excerpt audit. Drop your PDFs on the left to audit full assignments."
            : `Audit completed for ${result.metrics.mainFilename} (${result.metrics.wordsAlpha.toLocaleString()} alphabetic tokens).`}
        </div>
        <div className="report-toolbar-btns">
          <button type="button" className="btn" onClick={() => window.print()}>
            <Printer size={15} />
            Print A4
          </button>
          <button
            type="button"
            className="btn btn-navy"
            onClick={() => void onDownloadPdf()}
            disabled={exporting}
          >
            <Download size={15} />
            {exporting ? "Building PDF..." : "Download 1-Page PDF"}
          </button>
        </div>
      </div>

      <article className="report-sheet">
        <div className="sheet-header-band">
          <div className="sheet-header-left">
            <span className="brand-mark" aria-hidden="true">
              <svg width="16" height="16" viewBox="0 0 16 16" fill="none">
                <path
                  d="M3.2 8.4L6.4 11.4L12.8 4.8"
                  stroke="white"
                  strokeWidth="2.1"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              </svg>
            </span>
            <span className="sheet-brand">PlagaCheck</span>
            <span className="sheet-sub">Plagiarism &amp; Similarity Report</span>
          </div>
          <div className="sheet-meta-id">
            Report ID: {result.reportId} | {result.auditDate}
          </div>
        </div>

        <div className="sheet-body">
          <h1 className="paper-title">
            {result.metadata.paperTitle || result.metrics.mainFilename}
          </h1>
          <div className="meta-grid">
            {result.metadata.studentLine && (
              <div>
                <strong>Author:</strong> {result.metadata.studentLine}
              </div>
            )}
            {(result.metadata.courseCode || result.metadata.courseTitle) && (
              <div>
                <strong>Course:</strong>{" "}
                {[result.metadata.courseCode, result.metadata.courseTitle]
                  .filter(Boolean)
                  .join(" — ")}
              </div>
            )}
            {result.metadata.department && (
              <div>
                <strong>Department:</strong> {result.metadata.department}
              </div>
            )}
            <div>
              <strong>File:</strong>{" "}
              <span className="mono-cell">{result.metrics.mainFilename}</span>
            </div>
          </div>

          <div className="hero-split">
            <div className="hero-card">
              <div className="card-eyebrow">PLAGIARISM / SIMILARITY INDEX</div>
              <div className="sim-headline">
                <span className="sim-big">{simLabel}</span>
                <span className="status-box">{statusLabel}</span>
              </div>
              <div className="spectrum-track" aria-hidden="true">
                <div className="spectrum-fill" style={{ width: `${simBarPct}%` }} />
              </div>
              <table className="kv-table">
                <tbody>
                  <tr>
                    <td>Plagiarism / 5-Gram Similarity</td>
                    <td>{result.union5GramPct.toFixed(2)}%</td>
                  </tr>
                  <tr>
                    <td>7-Gram Phrase Match</td>
                    <td>{result.union7GramPct.toFixed(2)}%</td>
                  </tr>
                  <tr>
                    <td>10-Gram Verbatim Copy</td>
                    <td>{result.union10GramPct.toFixed(2)}%</td>
                  </tr>
                  <tr>
                    <td>Unique / Original Content</td>
                    <td style={{ color: "var(--accent-teal)" }}>
                      {result.unique5GramPct.toFixed(2)}%
                    </td>
                  </tr>
                </tbody>
              </table>
            </div>

            <div className="hero-card white-card">
              <div className="card-eyebrow">DOCUMENT SUBMISSION DETAILS</div>
              <table className="kv-table">
                <tbody>
                  <tr>
                    <td>Body Word Count (Alphabetic Tokens)</td>
                    <td>{result.metrics.wordsAlpha.toLocaleString()}</td>
                  </tr>
                  <tr>
                    <td>Body Word Count (Whitespace)</td>
                    <td>{result.metrics.wordsWhitespace.toLocaleString()}</td>
                  </tr>
                  <tr>
                    <td>Characters (Excluding Spaces)</td>
                    <td>{result.metrics.charsNoSpace.toLocaleString()}</td>
                  </tr>
                  <tr>
                    <td>Sentences / Prose Paragraphs</td>
                    <td>
                      {result.metrics.sentences.toLocaleString()} / {result.metrics.paragraphs}
                    </td>
                  </tr>
                  <tr>
                    <td>Evaluated Body / Total Pages</td>
                    <td>
                      {result.metrics.bodyPages} / {result.metrics.totalPages} pages
                    </td>
                  </tr>
                  <tr>
                    <td>Reading / Speaking Duration</td>
                    <td>
                      {result.metrics.readMin} min / {result.metrics.speakMin} min
                    </td>
                  </tr>
                </tbody>
              </table>
            </div>
          </div>

          <div className="section-hdr">
            <h2>PRIMARY SOURCES</h2>
            <span>
              {result.sources.length} Reference Documents ({result.totalSourcePages} pp. |{" "}
              {result.totalSourceTokens.toLocaleString()} Tokens)
            </span>
          </div>

          <table className="sources-table">
            <thead>
              <tr>
                <th className="center-col" style={{ width: "44px" }}>
                  #
                </th>
                <th>Reference Source Document</th>
                <th className="num-col">Pages</th>
                <th className="num-col">Tokens</th>
                <th className="center-col">Match Profile</th>
                <th className="num-col">5-Gram</th>
                <th className="num-col">7-Gram</th>
              </tr>
            </thead>
            <tbody>
              {result.sources.map((src) => {
                const rankClass =
                  src.rank === 1 ? "rank-1" : src.rank <= 3 ? "rank-mid" : "rank-low";
                const barWidth = Math.max(4, Math.min(100, src.overlap5GramPct * 20));
                const isSelected = selectedSource === src.filename;
                return (
                  <tr
                    key={src.filename}
                    onClick={() =>
                      setSelectedSource(isSelected ? null : src.filename)
                    }
                    title="Click to inspect 7-gram overlaps from this source"
                  >
                    <td className="center-col">
                      <span className={`rank-badge ${rankClass}`}>{src.rank}</span>
                    </td>
                    <td className="mono-cell">
                      {src.filename}
                      {src.url && (
                        <a
                          href={src.url}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="source-link"
                          onClick={(e) => e.stopPropagation()}
                        >
                          [{src.sourceOrigin ?? "DOI"}]
                        </a>
                      )}
                    </td>
                    <td className="num-col">{src.pages}</td>
                    <td className="num-col">{src.tokens.toLocaleString()}</td>
                    <td className="center-col">
                      <span className="inline-bar-track">
                        <span
                          className="inline-bar-fill"
                          style={{ width: `${barWidth}%`, display: "block" }}
                        />
                      </span>
                    </td>
                    <td className="num-col">{src.overlap5GramPct.toFixed(2)}%</td>
                    <td className="num-col">{src.overlap7GramPct.toFixed(2)}%</td>
                  </tr>
                );
              })}
            </tbody>
            <tfoot>
              <tr>
                <td />
                <td>Combined {result.sources.length}-Source Corpus Union (100% Body Scan)</td>
                <td className="num-col">{result.totalSourcePages}</td>
                <td className="num-col">{result.totalSourceTokens.toLocaleString()}</td>
                <td className="center-col">
                  {result.union5GramPct < 1 ? "Passed (<1%)" : "Audited"}
                </td>
                <td className="num-col">{result.union5GramPct.toFixed(2)}%</td>
                <td className="num-col">{result.union7GramPct.toFixed(2)}%</td>
              </tr>
            </tfoot>
          </table>

          {activeSnippets.length > 0 && (
            <div className="snippets-box">
              <div className="card-eyebrow" style={{ marginBottom: 6 }}>
                MATCHED PHRASES &amp; SENTENCE CONTEXT{" "}
                {selectedSource ? `(${selectedSource})` : "(ALL SOURCES — CLICK A ROW TO FILTER)"}
              </div>
              <ul className="snippet-list">
                {activeSnippets.slice(0, 8).map((item, idx) => (
                  <li key={`${item.sourceFilename}-${idx}`} style={{ marginBottom: 6 }}>
                    <div>
                      <mark className="match-hl">"{item.phrase}"</mark>{" "}
                      <span className="snippet-meta">
                        ({item.lengthWords}-word match — {item.sourceFilename})
                      </span>
                    </div>
                    {item.sentence && (
                      <div className="snippet-sentence">Context: {item.sentence}</div>
                    )}
                  </li>
                ))}
              </ul>
            </div>
          )}

          <div className="methodology-box">
            <strong>Plagiarism Check Methodology &amp; Scope:</strong> <strong>PlagaCheck</strong>{" "}
            checked 100% of the prose across {result.metrics.bodyPages} body page(s) (
            {result.metrics.wordsAlpha.toLocaleString()} alphabetic tokens) inside your browser
            with bibliography stop-markers and line-break hyphens normalized prior to lowercase
            alphabetic sliding <em>n</em>-gram plagiarism detection (<em>n</em> = 5, 7, 10
            consecutive words) against{" "}
            {result.sources.length > 0
              ? `${result.sources.length} reference source(s) (${result.onlineCheckedCount} fetched live via OpenAlex, Crossref & Wikipedia, ${result.uploadedCheckedCount} uploaded file(s))`
              : "0 matched sources (document integrity statistics computed)"}
            . Remaining sub-1% overlaps reflect shared technical nomenclature rather than verbatim
            plagiarism.
          </div>
        </div>
      </article>
    </section>
  );
}
