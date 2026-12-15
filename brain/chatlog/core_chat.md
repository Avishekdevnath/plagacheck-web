# PlagaCheck Web Active State

- **Last Updated:** 2026-12-15
- **Deliverable:** `plagacheck-web/` (Vite + React + TypeScript + `pdfjs-dist` + `pdf-lib` + `onlineSources.ts` for automatic browser OpenAlex/Crossref checking, `vercel.json` configured for `npm run build` -> `dist/`).
- **Verified:** Single-step Turnitin-style upload flow (automatic OpenAlex & Crossref lookup, collapsed optional metadata/files drawer, fixed long-filename wrapping), generic `John Doe` (`DEMO 101`) opt-in demo sample, `6/6` Vitest unit tests passing (`185ms`), `tsc -b && vite build` clean (`EXIT:0`), live browser verification at `http://localhost:5173` (live `api.openalex.org` + `api.crossref.org` 200 OK, 0 console/network errors), commit `868ed71` on local `main`.
- **GitHub Sync:** Remote `origin` set to `https://github.com/Avishekdevnath/plagacheck-web.git` (latest commit `868ed71` ready to push when user confirms).
