/**
 * The work index.
 *
 * ⚠️  EVERY ENTRY BELOW IS A PLACEHOLDER. ⚠️
 *
 * The previous site shipped three case studies — "FinFlow", "Ops Console" and
 * "MedSync" — carrying specific claims ($2M+ daily transactions, a 6-week MVP,
 * a 60% onboarding reduction, HIPAA compliance). Those were confirmed as
 * filler, so none of them, and none of their numbers, appear here. Inventing
 * replacements would be worse: fabricated client outcomes on a studio site are
 * a liability, not a placeholder.
 *
 * What is here instead is the real *shape* of a case study, described in terms
 * of the work NPA genuinely does, with `placeholder: true` on every entry so
 * the UI can mark them honestly and refuse to link them anywhere.
 *
 * To publish a real one: replace the entry, set `placeholder: false`, and add
 * `cover` (1600x1000 or wider, in /public/work/). The grid handles the rest.
 */

export interface WorkItem {
  slug: string;
  title: string;
  summary: string;
  sector: string;
  year: string;
  scope: string[];
  /** Marks the entry as awaiting real content. Never ship `false` unverified. */
  placeholder: boolean;
  /** Path under /public. Falls back to a generated blueprint plate when absent. */
  cover?: string;
}

export const WORK: WorkItem[] = [
  {
    slug: 'platform-build',
    title: 'Multi-tenant web application',
    summary:
      'Architecture, data model, application and deployment for a multi-tenant product.',
    sector: 'Placeholder',
    year: 'TBC',
    scope: ['Architecture', 'Full-stack', 'Deployment'],
    placeholder: true,
  },
  {
    slug: 'intelligent-systems',
    title: 'Internal document retrieval',
    summary:
      'Retrieval-augmented search over existing company documents.',
    sector: 'Placeholder',
    year: 'TBC',
    scope: ['RAG', 'Data pipeline', 'Interface'],
    placeholder: true,
  },
  {
    slug: 'operations-tooling',
    title: 'Internal operations software',
    summary:
      'Internal application replacing spreadsheets and manual steps for an existing workflow.',
    sector: 'Placeholder',
    year: 'TBC',
    scope: ['Internal tooling', 'GUI', 'Automation'],
    placeholder: true,
  },
  {
    slug: 'rapid-mvp',
    title: 'First version of a new product',
    summary:
      'First deployable version of a new product, developed within a short cycle.',
    sector: 'Placeholder',
    year: 'TBC',
    scope: ['Prototype', 'Product', 'Infrastructure'],
    placeholder: true,
  },
];

/** True while nothing real has been published yet — drives the notice on /work. */
export const ALL_PLACEHOLDER = WORK.every((item) => item.placeholder);
