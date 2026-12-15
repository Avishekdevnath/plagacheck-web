# PlagaCheck Web

Client-side academic originality & corpus similarity checker built with React, TypeScript, Vite, `pdfjs-dist`, and `pdf-lib`.

## Features
- **Zero Upload Limits:** Extracts text from manuscript PDFs/TXT and multiple reference PDFs (`Source/*.pdf`) directly inside the browser via PDF.js.
- **Deterministic N-Gram Analysis:** Normalizes line-break hyphens and evaluates `5-gram`, `7-gram`, and `10-gram` sequence overlaps across 100% of body prose, with configurable bibliography exclusion (`6. References`).
- **Turnitin-Style Report View & 1-Page PDF Export:** Generates a vector 1-page A4 PDF (`pdf-lib`, minimum `10 pt` text, justified methodology summary) and `@media print` A4 layout.
- **Interactive Source Breakdown:** Ranked Primary Sources table with clickable 7-gram phrase inspection and Light/Dark mode support.

## Local Development

```bash
npm install
npm test
npm run dev
```

## Production Build & Vercel Deployment

```bash
npm run build
```

1. Push this directory (`plagacheck-web`) to a GitHub repository.
2. In Vercel, click **Add New Project**, import the repository, and keep the detected **Vite** preset (`Build Command: npm run build`, `Output Directory: dist` defined in `vercel.json`).
3. Click **Deploy**.
