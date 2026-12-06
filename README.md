# LAV Tracker (`altavelocidade`)

Bilingual (Portuguese / English) static web tracker for Portugal's High-Speed Rail projects, built with React, Vite, Tailwind CSS, Zod, `date-fns`, `d3-scale`, `@floating-ui/react`, `lucide-react`, and `usehooks-ts`.

Production builds output directly to `docs/` for GitHub Pages (`base: '/altavelocidade/'`). Do not hand-edit files in `docs/`.

---

## Canonical Data Model (V2.0)

All project, status, milestone, interval, and map data lives in four canonical JSON databases under `src/data/` following the **Once-Only Principle**:

- **`src/data/statuses.json`** — Reusable status definitions (`s1`–`s8`: `Estudo Prévio e EIA`, `Avaliação Ambiental (AIA)`, `Concurso Público`, `Avaliação e Adjudicação`, `Projeto e Licenciamento`, `Obras em Curso`, `Ensaios e Certificação`, `Em Serviço`) with colors, Tailwind badge classes, bilingual labels, legend order, and signaling light rules (`signalLightMode`).
- **`src/data/projects.json`** — Site labels/chart range (`site`), ordered `chapters` (including `hasSignalingReadiness` on LAV corridors and the dedicated `sinalizacao` chapter), `projects` (bilingual metadata, details, planned schedules, `signalingCoverage` + `conventionalScope` on signaling contracts, `rollingStock` counts + per-unit `unitStatuses`, optional `tracks` / `statusOverrideId`), and SVG `map` geometry (`routes`, `signals` with `overlayPathD`, `stations`).
- **`src/data/milestones.json`** — Chronological project/track milestones with stable IDs, ISO dates (`YYYY-MM-DD`, using `YYYY-MM-01` for month-level precision), bilingual labels, explicit `predicted` boolean flags, and `source` (`http(s)` URL or `null`).
- **`src/data/intervals.json`** — Status intervals linked by milestone IDs (`projectId`, optional `trackId`, `statusTypeId`, `startMilestoneId`, `endMilestoneId`, and `containedMilestoneIds`).

### Conventions & Rules

- **Shared boundary milestones**: Consecutive intervals may share the same boundary milestone (`interval[n].endMilestoneId === interval[n+1].startMilestoneId`). `containedMilestoneIds` holds intermediate milestones strictly within the interval without duplicating endpoints.
- **Predictions & sources**:
  - Confirmed milestones (`predicted: false`) require an absolute `http://` or `https://` `source` URL.
  - Forecast milestones (`predicted: true`) use `source: null` (or a real `http(s)` URL if officially published); `source: "#"` is invalid.
- **Interval opacity modes** (derived in `src/data/normalize.js`):
  - `confirmed` (`!start.predicted && !end.predicted`) → opaque bar.
  - `half-predicted` (`!start.predicted && end.predicted`) → opaque-to-transparent split bar.
  - `predicted` (`start.predicted && end.predicted`) → low-opacity bar.
- **Derived project status**: Computed automatically from the latest confirmed-start interval (`predicted: false`), falling back to `statusOverrideId` (or `s1`) only when a project has no confirmed-start intervals yet.
- **UI data boundary**: Components must import normalized view models from `src/data/normalize.js` (enforced by ESLint `no-restricted-imports`), never raw JSON files.
- **Community suggestions**: The `/submit` form reads/writes via Google Apps Script / Google Sheets (`GOOGLE_SHEETS_SETUP.md`) and remains separate from canonical project data.

---

## Scripts

```bash
npm run dev       # Validates canonical JSON (predev) and starts Vite dev server
npm run build     # Validates canonical JSON (prebuild) and builds production bundle into docs/
npm test          # Runs Vitest suite (schema validation, normalization, timeline scaling)
npm run lint      # Runs ESLint 9 across src/, scripts/, and config
npm run schemas   # Regenerates JSON Schemas in src/data/schemas/ from Zod
```
