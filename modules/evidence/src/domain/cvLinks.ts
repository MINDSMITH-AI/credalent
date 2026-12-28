// Links behind a CV's words (AIV-P1-704): pure rules over the reader's links and Document Intelligence's layout. Apart from
// cv.ts because it needs node:net, and the module's contracts, which client components import values from, reach cv.ts.
import type { UnusualContent } from '@credalent/ai';
import { isIP } from 'node:net';
import { cvWorkLinks, end, hiddenText, overlaps, profileLogins, repositoryLinks, type CvLayout } from './cv.ts';
import { checkLinkUrl } from './link.ts';
import { isRefusedAddress } from './linkAddress.ts';

/** A link the file holds behind words (a PDF link annotation, a DOCX hyperlink): where it points and where it sits. */
export type CvLink = {
  url: string;
  page: number | null;
  /** Points from the page's top left (PDF only). */
  box: { x0: number; y0: number; x1: number; y1: number } | null;
  /** The linked words (DOCX only). */
  text: string | null;
  /** An empty or off-page box, or words a reader cannot see. */
  hidden: boolean;
};

/** The most links behind words one CV adds to the links its text writes (AIV-P1-704): its own few, never a padded list. */
const MAX_BEHIND_TEXT_LINKS = 10;
const POINTS_PER_INCH = 72;

const readableUrl = (url: string) => {
  const parsed = checkLinkUrl(url);
  const host = parsed?.hostname.replace(/^\[(.*)\]$/, '$1') ?? '';
  // SAFETY: https only, no credentials, no private or link-local address literal.
  return parsed && !(isIP(host) !== 0 && isRefusedAddress(host)) ? parsed.href : null;
};

/**
 * The addresses of links behind words that may be read (AIV-P1-704), in page order, at most MAX_BEHIND_TEXT_LINKS. They
 * go through the same `repositoryLinks`, `profileLogins` and `cvWorkLinks` as text links (appended to the text), so the
 * same caps, de-duplication and https rule apply. Left out: a hidden or off-page link; one over words that are aimed at
 * the AI or hidden in the file (`excluded`, `aimed`); anything but https, a link with credentials, and an IP address that
 * is not public (hosts that resolve to one are refused by the fetch). The words are never sent to the model.
 */
export function linksBehindText(
  links: readonly CvLink[],
  layout: CvLayout,
  excluded: readonly { start: number; end: number }[],
  aimed: (words: string) => boolean,
): string[] {
  const inExcluded = (span: { start: number; end: number }) => excluded.some((e) => overlaps(e, span));
  const underBox = (link: CvLink) => {
    const { box } = link;
    const page = layout.pages.find((p) => p.pageNumber === link.page);
    if (!box) return [];
    // shortcut: a page in pixels (an image CV) has no points to compare, so its box links are dropped; read the page's DPI to keep them.
    // SAFETY: fail closed: a box whose page or unit cannot be matched cannot be shown visible, so the link is dropped.
    if (!page || page.unit !== 'inch') return null;
    return page.lines.filter((line) => {
      const xs = line.polygon.filter((_, i) => i % 2 === 0).map((v) => v * POINTS_PER_INCH);
      const ys = line.polygon.filter((_, i) => i % 2 === 1).map((v) => v * POINTS_PER_INCH);
      return (
        xs.length > 0 &&
        Math.min(...xs) <= box.x1 &&
        Math.max(...xs) >= box.x0 &&
        Math.min(...ys) <= box.y1 &&
        Math.max(...ys) >= box.y0
      );
    });
  };
  const isReadable = (link: CvLink) => {
    // SAFETY: words aimed at the AI, or text a reader cannot see, make a link unreadable.
    if (link.hidden || (link.text !== null && aimed(link.text))) return false;
    const under = underBox(link);
    if (!under) return false;
    const lines = under.flatMap((line) => line.spans.map((x) => ({ start: x.offset, end: end(x) })));
    if (lines.some(inExcluded)) return false;
    const words = link.text?.trim();
    if (!words) return true;
    // Every place the words sit in the CV text; the link stands if any is readable (the words may repeat elsewhere).
    const places: { start: number; end: number }[] = [];
    for (let at = layout.content.indexOf(words); at >= 0; at = layout.content.indexOf(words, at + words.length))
      places.push({ start: at, end: at + words.length });
    return places.length === 0 || places.some((place) => !inExcluded(place));
  };
  return links
    .filter(isReadable)
    .flatMap((link) => readableUrl(link.url) ?? [])
    .slice(0, MAX_BEHIND_TEXT_LINKS);
}

/**
 * Every link one CV lists that may be read, by the one set of rules for a first parse, a re-read and its preview
 * (AIV-P1-703). A repository, profile or work link a reader cannot see, or inside text aimed at the AI, is left out
 * (AIV-P1-119). Links behind words are appended to the text, so the same caps, de-duplication, https rule and exclusions
 * apply (AIV-P1-704). `notRead`: work links past the cap.
 */
export function linksInCv(layout: CvLayout, behind: readonly CvLink[], unusual: (text: string) => UnusualContent[]) {
  const excluded = [...unusual(layout.content), ...hiddenText(layout, true)];
  const text = [
    layout.content,
    ...linksBehindText(behind, layout, excluded, (words) => unusual(words).length > 0),
  ].join('\n');
  const work = cvWorkLinks(text, excluded);
  return {
    repositories: repositoryLinks(text, excluded),
    profiles: profileLogins(text, excluded),
    links: work.links,
    notRead: work.notRead,
  };
}
