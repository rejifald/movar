/*
 * Routes, spheres and ordering for the «Для української» directory.
 *
 * What is here vs. in `i18n.ts`: this module holds the things that are the
 * same in both locales — the route, the sphere ids, their fixed order, and the
 * sort. The *words* (sphere names, headings, the disclaimer) live in `i18n.ts`
 * under the bilingual parity contract, because the page ships in English and
 * Ukrainian and a missing half should be a build failure.
 *
 * The entries themselves are one Markdown file each under
 * `src/content/projects/` — see `src/content.config.ts` for the schema and
 * `docs/articles/for-ukrainian.plan.md` for why the directory works the way it
 * does (unconditional listing, nothing ranked, consent before naming anyone).
 */
import type { Locale } from '../i18n';

/**
 * The spheres, in the order the page renders them.
 *
 * Grouped by what a reader arrives wanting — games, a way to write better, a
 * typeface — rather than by what a project does to the language. That ordering
 * is deliberate and is also why there is no rank, score or tier anywhere in
 * this feature: the directory promotes these projects, and it is in no
 * position to grade them.
 *
 * `creators` is the one sphere named for a form rather than a subject: a
 * channel, podcast or blog by an individual author. It is still what a reader
 * arrives wanting — something to watch or listen to — and because a channel is
 * also about something, its entries usually name a second sphere as well.
 *
 * Fixed enum, mirrored by the collection schema. Adding a sphere is a
 * deliberate edit here and there; a submission cannot invent one, or the
 * taxonomy dissolves within a month.
 */
export const SPHERES = [
  'games',
  'education',
  'writing',
  'books',
  'media',
  'creators',
  'typography',
  'technology',
] as const;

export type Sphere = (typeof SPHERES)[number];

/**
 * The entries of one sphere. An entry may belong to several and is listed in
 * full under each: a gaming channel is an answer both to "games" and to
 * "something to watch", and neither place is its main one.
 */
export function entriesInSphere<T extends { data: { sphere: readonly Sphere[] } }>(
  entries: readonly T[],
  sphere: Sphere,
): T[] {
  return entries.filter((entry) => entry.data.sphere.includes(sphere));
}

/**
 * Sort entries within a sphere alphabetically, by the *page locale's* rules.
 *
 * Alphabetical is not an aesthetic choice: any other order is a ranking, and
 * the top of a list is a position of favour. The two locales therefore show
 * different orders — a Ukrainian collator sorts «Горох» and `Fixel` differently
 * from an English one — and that is correct rather than a bug. The page says
 * so in as many words, which is what stops the result reading as arbitrary.
 */
export function sortEntriesByName<T extends { data: { name: string } }>(
  entries: readonly T[],
  lang: Locale,
): T[] {
  const collator = new Intl.Collator(lang === 'uk' ? 'uk' : 'en');
  return entries.toSorted((a, b) => collator.compare(a.data.name, b.data.name));
}

/**
 * Above this width-to-height ratio a project mark is a wordmark, not a
 * symbol. A symbol sits in the same 14×14 box as the globe a card without a
 * mark shows; a wordmark keeps the address line's 16px height, runs up to
 * 48px wide, and is followed by a `·` so its letters never read as the start
 * of the host. Design: `docs/design/for-ukrainian/anatomy.md`.
 */
const WORDMARK_MIN_RATIO = 1.5;

export type MarkShape = 'square' | 'wordmark';

export function markShape(mark: { width: number; height: number }): MarkShape {
  return mark.width / mark.height > WORDMARK_MIN_RATIO ? 'wordmark' : 'square';
}
