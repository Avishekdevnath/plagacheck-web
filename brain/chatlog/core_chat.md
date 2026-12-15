# PlagaCheck Web Active State

- **Last Updated:** 2026-12-15
- **Deliverable:** `plagacheck-web/` (Vite + React + TypeScript + `pdfjs-dist` + `pdf-lib` + `onlineSources.ts` checking OpenAlex, Crossref polite pool, and Wikipedia full-text extracts with balanced provider quotas, `vercel.json` for `npm run build` -> `dist/`).
- **Verified:** `Plagiarism & Similarity Report` labeling across web UI, `pdf-lib` 1-page PDF export, and Python CLI (`plagacheck/`); dynamic 2-column cover-page parsing + coordinate Y-gap paragraph detection; highlighted matched sentence context inspector; `8/8` Vitest tests (`181ms`), `3/3` Python CLI tests (`0.167s`), `tsc -b && vite build` clean, live browser verification on `HORT_503_Brassinosteroids_Abiotic_Stress_Horticultural_Crops.pdf` (`0` console/429 errors), and visual PDF export inspection (`verify_web_export.pdf`).
- **GitHub Sync:** Remote `origin` set to `https://github.com/Avishekdevnath/plagacheck-web.git` (latest local `main` commits ready to push for Vercel deployment).
