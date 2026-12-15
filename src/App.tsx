import { useEffect, useRef, useState } from "react";
import { ChevronDown, FileText, Moon, Play, Sun, Trash2, Upload } from "lucide-react";
import { ReportView } from "./components/ReportView";
import { buildPlagaCheckPdf } from "./lib/exportPdf";
import { fetchOnlineScholarlySources } from "./lib/onlineSources";
import { extractDocumentFromFile } from "./lib/pdfExtract";
import {
  DEMO_SAMPLE,
  EMPTY_METADATA,
  extractBodyPages,
  extractDocumentMetadata,
  inferPaperTitle,
  runPlagaCheck,
} from "./lib/plagacheck";
import type { ExtractedDocument, PlagaCheckResult, ReportMetadata } from "./types";

type Theme = "light" | "dark";

function getInitialTheme(): Theme {
  if (typeof window === "undefined") return "light";
  const saved = window.localStorage.getItem("plagacheck-theme");
  if (saved === "light" || saved === "dark") return saved;
  return window.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";
}

export function App() {
  const [theme, setTheme] = useState<Theme>(getInitialTheme);
  const [inputMode, setInputMode] = useState<"file" | "paste">("file");
  const [manuscript, setManuscript] = useState<ExtractedDocument | null>(null);
  const [pastedText, setPastedText] = useState("");
  const [sources, setSources] = useState<ExtractedDocument[]>([]);
  const [autoOnline, setAutoOnline] = useState(true);
  const [metadata, setMetadata] = useState<ReportMetadata>(EMPTY_METADATA);
  const [result, setResult] = useState<PlagaCheckResult | null>(null);
  const [isDemo, setIsDemo] = useState(false);
  const [statusMsg, setStatusMsg] = useState<string>("");
  const [errorMsg, setErrorMsg] = useState<string>("");
  const [busy, setBusy] = useState(false);
  const [exporting, setExporting] = useState(false);

  const manuscriptInputRef = useRef<HTMLInputElement | null>(null);
  const sourcesInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    document.documentElement.setAttribute("data-theme", theme);
    window.localStorage.setItem("plagacheck-theme", theme);
  }, [theme]);

  async function handleManuscriptFiles(files: FileList | null) {
    if (!files || files.length === 0) return;
    const file = files[0];
    setErrorMsg("");
    setBusy(true);
    try {
      const doc = await extractDocumentFromFile(file, (pg, tot) => {
        setStatusMsg(`Extracting ${file.name} (page ${pg}/${tot})...`);
      });
      setManuscript(doc);
      const parsedMeta = extractDocumentMetadata(doc, metadata.auditDate, metadata.stopHeading);
      setMetadata(parsedMeta);
      const detectedTag = parsedMeta.studentLine ? ` • ${parsedMeta.studentLine}` : "";
      setStatusMsg(`Ready: ${doc.filename} (${doc.totalPages} pp.${detectedTag}).`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Failed to read manuscript.");
    } finally {
      setBusy(false);
    }
  }

  async function handleSourceFiles(files: FileList | null) {
    if (!files || files.length === 0) return;
    setErrorMsg("");
    setBusy(true);
    try {
      const nextDocs: ExtractedDocument[] = [];
      const list = Array.from(files);
      for (let i = 0; i < list.length; i += 1) {
        const f = list[i];
        const doc = await extractDocumentFromFile(f, (pg, tot) => {
          setStatusMsg(`Extracting source ${i + 1}/${list.length}: ${f.name} (${pg}/${tot})...`);
        });
        nextDocs.push({ ...doc, sourceOrigin: "uploaded" });
      }
      setSources((prev) => {
        const existingNames = new Set(nextDocs.map((d) => d.filename));
        return [...prev.filter((p) => !existingNames.has(p.filename)), ...nextDocs];
      });
      setStatusMsg(`Added ${nextDocs.length} reference file(s).`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Failed to read reference files.");
    } finally {
      setBusy(false);
    }
  }

  async function handleRunAudit() {
    setErrorMsg("");
    const activeDoc: ExtractedDocument | null =
      inputMode === "paste"
        ? pastedText.trim().length > 0
          ? {
              filename: "Pasted_Manuscript.txt",
              pagesText: [pastedText],
              totalPages: 1,
              kind: "text",
            }
          : null
        : manuscript;

    if (!activeDoc) {
      setErrorMsg("Upload a manuscript PDF/TXT or paste text to start.");
      return;
    }

    setBusy(true);
    try {
      const parsedFallback = extractDocumentMetadata(
        activeDoc,
        metadata.auditDate,
        metadata.stopHeading
      );
      const effectiveMeta: ReportMetadata = {
        ...metadata,
        paperTitle: metadata.paperTitle.trim() || parsedFallback.paperTitle || inferPaperTitle(activeDoc),
        courseCode: metadata.courseCode.trim() || parsedFallback.courseCode,
        courseTitle: metadata.courseTitle.trim() || parsedFallback.courseTitle,
        studentLine: metadata.studentLine.trim() || parsedFallback.studentLine,
        department: metadata.department.trim() || parsedFallback.department,
      };
      setMetadata(effectiveMeta);

      let combinedCorpus = [...sources];
      let warningNote = "";

      if (autoOnline) {
        const bodySample = extractBodyPages(activeDoc.pagesText, effectiveMeta.stopHeading).join("\n");
        const { docs: onlineDocs, warnings } = await fetchOnlineScholarlySources(
          bodySample,
          effectiveMeta.paperTitle,
          (msg) => setStatusMsg(msg)
        );
        combinedCorpus = [...sources, ...onlineDocs];
        if (warnings.length > 0) warningNote = warnings[0];
      }

      const audit = runPlagaCheck(activeDoc, combinedCorpus, effectiveMeta);
      setResult(audit);
      setIsDemo(false);
      setStatusMsg(
        warningNote ||
          `Completed: ${audit.metrics.wordsAlpha.toLocaleString()} words checked against ${audit.sources.length} source(s).`
      );
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Audit failed.");
    } finally {
      setBusy(false);
    }
  }

  function handleLoadDemo() {
    setErrorMsg("");
    setMetadata(DEMO_SAMPLE.metadata);
    setResult(runPlagaCheck(DEMO_SAMPLE.manuscript, DEMO_SAMPLE.sources, DEMO_SAMPLE.metadata));
    setIsDemo(true);
    setStatusMsg("Loaded sample report (John Doe).");
  }

  async function handleDownloadPdf() {
    if (!result) return;
    setExporting(true);
    try {
      const bytes = await buildPlagaCheckPdf(result);
      const blob = new Blob([bytes as unknown as BlobPart], { type: "application/pdf" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `PlagaCheck_${result.reportId}.pdf`;
      a.click();
      URL.revokeObjectURL(url);
    } finally {
      setExporting(false);
    }
  }

  return (
    <div className="app-shell">
      <header className="topbar">
        <div className="brand-group">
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
          <span className="brand-name">PlagaCheck</span>
          <span className="brand-sub">Plagiarism &amp; Originality Checker</span>
        </div>

        <div className="topbar-actions">
          <button type="button" className="btn" onClick={handleLoadDemo}>
            Load Sample
          </button>
          <button
            type="button"
            className="btn"
            onClick={() => setTheme((prev) => (prev === "light" ? "dark" : "light"))}
            aria-label={`Switch to ${theme === "light" ? "dark" : "light"} mode`}
          >
            {theme === "light" ? <Moon size={15} /> : <Sun size={15} />}
            {theme === "light" ? "Dark" : "Light"}
          </button>
        </div>
      </header>

      <main className="workspace">
        <aside className="sidebar">
          <div className="panel">
            <h2 className="panel-title">Submit Manuscript</h2>
            <div className="mode-tabs">
              <button
                type="button"
                className={`mode-tab ${inputMode === "file" ? "active" : ""}`}
                onClick={() => setInputMode("file")}
              >
                Upload PDF / TXT
              </button>
              <button
                type="button"
                className={`mode-tab ${inputMode === "paste" ? "active" : ""}`}
                onClick={() => setInputMode("paste")}
              >
                Paste Text
              </button>
            </div>

            {inputMode === "file" ? (
              <>
                <div
                  className="dropzone"
                  role="button"
                  tabIndex={0}
                  onClick={() => manuscriptInputRef.current?.click()}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" || e.key === " ") manuscriptInputRef.current?.click();
                  }}
                  onDragOver={(e) => e.preventDefault()}
                  onDrop={(e) => {
                    e.preventDefault();
                    void handleManuscriptFiles(e.dataTransfer.files);
                  }}
                >
                  <Upload size={18} style={{ marginBottom: 4, color: "var(--accent-teal)" }} />
                  <div className="dropzone-main">Select or Drop Manuscript PDF / TXT</div>
                  <div className="dropzone-sub">No extra reference upload required</div>
                </div>
                <input
                  ref={manuscriptInputRef}
                  type="file"
                  accept=".pdf,.txt,.md,.tex"
                  hidden
                  onChange={(e) => void handleManuscriptFiles(e.target.files)}
                />
                {manuscript && (
                  <ul className="file-chip-list">
                    <li className="file-chip">
                      <span className="file-chip-name">{manuscript.filename}</span>
                      <span className="file-chip-meta">{manuscript.totalPages} pp.</span>
                      <button
                        type="button"
                        className="icon-btn"
                        aria-label="Remove manuscript"
                        onClick={() => setManuscript(null)}
                      >
                        <Trash2 size={14} />
                      </button>
                    </li>
                  </ul>
                )}
              </>
            ) : (
              <div className="field">
                <label htmlFor="paste-manuscript">Manuscript Prose</label>
                <textarea
                  id="paste-manuscript"
                  rows={7}
                  value={pastedText}
                  onChange={(e) => setPastedText(e.target.value)}
                  placeholder="Paste full assignment or paper text here..."
                />
              </div>
            )}

            <label className="checkbox-row">
              <input
                type="checkbox"
                checked={autoOnline}
                onChange={(e) => setAutoOnline(e.target.checked)}
              />
              <span>Automatically compare against online scholarly literature (OpenAlex &amp; Crossref)</span>
            </label>

            <button
              type="button"
              className="btn btn-primary"
              style={{ width: "100%", justifyContent: "center", marginTop: 12 }}
              onClick={() => void handleRunAudit()}
              disabled={busy}
            >
              <Play size={15} />
              {busy ? "Checking Plagiarism..." : "Run Plagiarism Check"}
            </button>

            {statusMsg && <div className="status-banner">{statusMsg}</div>}
            {errorMsg && <div className="status-banner error-banner">{errorMsg}</div>}
          </div>

          <details className="panel accordion">
            <summary>
              <span>Optional: Details &amp; Extra Reference PDFs ({sources.length})</span>
              <ChevronDown size={15} />
            </summary>

            <div className="field-grid">
              <div className="field">
                <label htmlFor="meta-title">Paper / Assignment Title</label>
                <input
                  id="meta-title"
                  value={metadata.paperTitle}
                  placeholder="Auto-detected from PDF if blank"
                  onChange={(e) => setMetadata({ ...metadata, paperTitle: e.target.value })}
                />
              </div>
              <div className="field">
                <label htmlFor="meta-code">Course Code</label>
                <input
                  id="meta-code"
                  value={metadata.courseCode}
                  placeholder="e.g. DEMO 101"
                  onChange={(e) => setMetadata({ ...metadata, courseCode: e.target.value })}
                />
              </div>
              <div className="field">
                <label htmlFor="meta-course">Course Title</label>
                <input
                  id="meta-course"
                  value={metadata.courseTitle}
                  placeholder="e.g. Research Methods"
                  onChange={(e) => setMetadata({ ...metadata, courseTitle: e.target.value })}
                />
              </div>
              <div className="field">
                <label htmlFor="meta-student">Author / Student ID</label>
                <input
                  id="meta-student"
                  value={metadata.studentLine}
                  placeholder="e.g. John Doe (ID: 0000-0001)"
                  onChange={(e) => setMetadata({ ...metadata, studentLine: e.target.value })}
                />
              </div>
              <div className="field">
                <label htmlFor="meta-dept">Department / Institution</label>
                <input
                  id="meta-dept"
                  value={metadata.department}
                  placeholder="e.g. Department of Engineering, Sample University"
                  onChange={(e) => setMetadata({ ...metadata, department: e.target.value })}
                />
              </div>
              <div className="field">
                <label htmlFor="meta-stop">Exclude From Heading</label>
                <input
                  id="meta-stop"
                  value={metadata.stopHeading}
                  onChange={(e) => setMetadata({ ...metadata, stopHeading: e.target.value })}
                  placeholder="6. References"
                />
              </div>
            </div>

            <div style={{ marginTop: 14 }}>
              <div
                className="dropzone"
                role="button"
                tabIndex={0}
                onClick={() => sourcesInputRef.current?.click()}
                onKeyDown={(e) => {
                  if (e.key === "Enter" || e.key === " ") sourcesInputRef.current?.click();
                }}
                onDragOver={(e) => e.preventDefault()}
                onDrop={(e) => {
                  e.preventDefault();
                  void handleSourceFiles(e.dataTransfer.files);
                }}
              >
                <FileText size={16} style={{ marginBottom: 4, color: "var(--accent-teal)" }} />
                <div className="dropzone-main">Optional: Add Specific Reference PDFs</div>
                <div className="dropzone-sub">Compare private PDFs alongside online papers</div>
              </div>
              <input
                ref={sourcesInputRef}
                type="file"
                accept=".pdf,.txt,.md"
                multiple
                hidden
                onChange={(e) => void handleSourceFiles(e.target.files)}
              />
              {sources.length > 0 && (
                <ul className="file-chip-list">
                  {sources.map((src) => (
                    <li key={src.filename} className="file-chip">
                      <span className="file-chip-name">{src.filename}</span>
                      <span className="file-chip-meta">{src.totalPages} pp.</span>
                      <button
                        type="button"
                        className="icon-btn"
                        aria-label={`Remove ${src.filename}`}
                        onClick={() =>
                          setSources((prev) => prev.filter((item) => item.filename !== src.filename))
                        }
                      >
                        <Trash2 size={14} />
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </details>
        </aside>

        {result ? (
          <ReportView
            result={result}
            isDemo={isDemo}
            onDownloadPdf={handleDownloadPdf}
            exporting={exporting}
          />
        ) : (
          <section className="report-sheet" aria-label="PlagaCheck Ready State">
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
              <div className="sheet-meta-id">Awaiting Manuscript</div>
            </div>
            <div className="sheet-body empty-state">
              <h2>Upload a Manuscript to Check Plagiarism</h2>
              <p>
                Upload your manuscript PDF/TXT (or paste text) on the left and click{" "}
                <strong>Run Plagiarism Check</strong>. PlagaCheck automatically scans your prose
                for plagiarism and textual similarity against open scholarly literature via
                OpenAlex and Crossref directly in your browser — no reference uploads required.
              </p>
              <ol className="empty-steps">
                <li>
                  <strong>Drop Manuscript:</strong> PDF extraction runs client-side with zero upload caps.
                </li>
                <li>
                  <strong>Automatic Literature Scan:</strong> Compares 5-, 7-, and 10-word sequences against matching scholarly works.
                </li>
                <li>
                  <strong>1-Page PDF Export:</strong> Download a formatted Turnitin-style summary report or print cleanly to A4.
                </li>
              </ol>
              <button type="button" className="btn" onClick={handleLoadDemo}>
                Preview Sample Report (John Doe)
              </button>
            </div>
          </section>
        )}
      </main>
    </div>
  );
}

export default App;
