export type SourceOrigin = "uploaded" | "OpenAlex" | "Crossref" | "Wikipedia";

export interface ExtractedDocument {
  filename: string;
  pagesText: string[];
  totalPages: number;
  kind: "pdf" | "text";
  url?: string;
  sourceOrigin?: SourceOrigin;
}

export interface ReportMetadata {
  courseCode: string;
  courseTitle: string;
  paperTitle: string;
  studentLine: string;
  department: string;
  auditDate: string;
  stopHeading: string;
}

export interface ManuscriptMetrics {
  mainFilename: string;
  totalPages: number;
  bodyPages: number;
  wordsAlpha: number;
  wordsWhitespace: number;
  charsNoSpace: number;
  sentences: number;
  paragraphs: number;
  readMin: number;
  speakMin: number;
}

export interface MatchSnippet {
  phrase: string;
  sourceFilename: string;
  sentence: string;
  lengthWords: number;
}

export interface SourceComparison {
  rank: number;
  filename: string;
  pages: number;
  tokens: number;
  overlap5GramPct: number;
  overlap7GramPct: number;
  matched7Grams: string[];
  url?: string;
  sourceOrigin?: SourceOrigin;
}

export interface PlagaCheckResult {
  reportId: string;
  auditDate: string;
  metadata: ReportMetadata;
  metrics: ManuscriptMetrics;
  sources: SourceComparison[];
  totalSourcePages: number;
  totalSourceTokens: number;
  union5GramPct: number;
  union7GramPct: number;
  union10GramPct: number;
  unique5GramPct: number;
  unique7GramPct: number;
  matchSnippets: MatchSnippet[];
  onlineCheckedCount: number;
  uploadedCheckedCount: number;
}
