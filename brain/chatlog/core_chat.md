# PlagaCheck Web Active State

- **Last Updated:** 2026-12-15
- **Deliverable:** `plagacheck-web/` (Vite + React + TypeScript + `pdfjs-dist` + `pdf-lib`, `vercel.json` configured for `npm run build` -> `dist/`).
- **Verified:** `5/5` Vitest unit tests passed (`src/lib/plagacheck.test.ts`), `tsc -b && vite build` passed (`EXIT:0`), browser verification at `http://localhost:4173` confirmed clean Light/Dark theme switching, 0 console/network errors, and working 1-page PDF download (`PlagaCheck_PC-9A8148.pdf`).
- **Deploy Note:** `vercel.cmd` (`Vercel CLI 54.14.0`) is installed locally but not yet authenticated; run `vercel login` in `plagacheck-web/` and then deploy (`vercel deploy`) when ready.
