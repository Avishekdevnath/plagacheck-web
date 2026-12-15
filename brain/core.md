# PlagaCheck Web Core Manifesto

- **Purpose:** Browser-first client-side manuscript originality & lexical similarity workspace ready for static Vercel deployment (`Option A`).
- **Stack:** Vite + React 19 + TypeScript + `pdfjs-dist` (client-side PDF parsing) + `pdf-lib` (client-side A4 1-page PDF report export) + Vitest.
- **Zero Server Upload Bottlenecks:** All PDF extraction and sliding `5/7/10-gram` corpus comparisons execute in-browser with zero 4.5 MB serverless upload cap.
- **Typography & UI Non-Negotiables:** WCAG AA Light/Dark theme switcher in primary header, minimum `10 pt` report body/label typography, full justification on prose methodology disclosures, zero glowing icon boxes or AI buzzwords.
