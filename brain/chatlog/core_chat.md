# PlagaCheck Web Active State

- **Last Updated:** 2026-12-15
- **Deliverable:** `plagacheck-web/` (Vite + React + TypeScript + `pdfjs-dist` + `pdf-lib` + `onlineSources.ts` for automatic browser OpenAlex/Crossref checking, `vercel.json` configured for `npm run build` -> `dist/`).
- **Verified:** Dynamic cover-page extraction (`paperTitle`, `courseCode`, `courseTitle`, `studentLine`, `department`), coordinate-aware PDF line/paragraph reconstruction (`extractDocumentMetadata`, `reconstructPageLines`, front-matter & bibliography skipping), automatic OpenAlex/Crossref checking (polite pool), generic `John Doe` (`DEMO 101`) opt-in demo sample, `8/8` Vitest tests, `tsc -b && vite build` clean, live browser upload test of `HORT_503_Brassinosteroids_Abiotic_Stress_Horticultural_Crops.pdf` (`25 / 29` body pages, `9,589` alpha words, `352 / 125` sentences/paragraphs, `11` live references).
- **GitHub Sync:** Remote `origin` set to `https://github.com/Avishekdevnath/plagacheck-web.git` (latest commit `868ed71` ready to push when user confirms).
