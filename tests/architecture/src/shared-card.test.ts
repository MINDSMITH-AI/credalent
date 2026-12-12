import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const repoRoot = join(import.meta.dirname, '..', '..', '..');

/**
 * Every card in the web app is the shared `Card` from `@credalent/ui`, so a change to Card reaches every page
 * (AIV-P1-505). A class string with both `rounded-card` and a border is a hand-built card.
 * The files below are not cards (menus, notes, rows, drop zones, previews) or are variants Card does not have yet.
 * Each entry: the file (under apps/web/src/features), how many such class strings it may hold, and why.
 * The count is exact, so a new hand-built card in a listed file fails too.
 */
export const ALLOWED: readonly (readonly [string, number, string])[] = [
  ['branding/components/BrandBar.tsx', 1, 'a preview strip of the workspace brand, not content'],
  ['branding/components/BrandingSection.tsx', 2, 'a warning note and a brand preview frame'],
  ['calibrate/components/SuggestedChange.tsx', 1, 'outlined in ink to mark a decision (Card has no variant yet)'],
  ['candidate-applications/components/MyApplications.tsx', 1, 'outlined in ink (Card has no variant yet)'],
  ['candidate-home/components/CandidateHome.tsx', 1, 'the raised hero card (Card has no variant yet)'],
  ['candidate-shell/components/AccountMenu.tsx', 1, 'a popover menu'],
  ['compare/components/Compare.tsx', 1, 'the ink-filled callout (Card has no variant yet)'],
  ['connected-apps/components/ConnectedAppsSection.tsx', 1, 'an empty-state box'],
  ['decision-pack/components/ClientGlance.tsx', 1, 'a raised preview of the client page'],
  ['decision-pack/components/EmailResults.tsx', 1, 'a recipient row'],
  ['decision-pack/components/PackOverview.tsx', 1, 'an ink start edge (Card has no variant yet)'],
  ['decision-pack/components/PackPreview.tsx', 1, 'a preview frame on the page background'],
  ['decision-pack/components/PacksList.tsx', 1, 'an empty-state box'],
  ['decision-pack/components/RecipientFields.tsx', 1, 'a field group'],
  ['decision-pack/components/SendShortlist.tsx', 3, 'a status note, a row and a field group inside a card'],
  ['decision-pack/components/SentShortlist.tsx', 1, 'outlined in ink (Card has no variant yet)'],
  ['decision-pack/components/ShareWithClient.tsx', 1, 'a recipient row'],
  [
    'desk/components/MovingOnItsOwn.tsx',
    1,
    'a <details>: Card wraps its body, which would break summary as first child',
  ],
  ['evidence-portal/components/PortalPage.tsx', 2, 'the preview frame of the whole page and an info note'],
  ['gallery/components/BrandSection.tsx', 1, 'a swatch tile in the gallery'],
  ['import/components/AddCvs.tsx', 1, 'a dashed drop zone'],
  ['insights/components/ValueLegend.tsx', 1, 'a legend strip'],
  ['interviews/components/SummaryCards.tsx', 1, 'the Interviews calendar cards (ink and highlighter variants)'],
  ['marketing-home/components/EvidenceCard.tsx', 1, 'the marketing evidence card (raised, own motion)'],
  ['marketing-home/components/RoleFamilies.tsx', 1, 'wrapped by the marketing Reveal, not a plain element'],
  ['mcp-widgets/components/CandidateCard.tsx', 1, 'a group inside a widget card'],
  ['public-jobs/components/JobDetail.tsx', 2, 'a bordered list, and the apply bar that is a bottom bar on phones'],
  ['ranking/components/DuplicateActions.tsx', 1, 'a field group'],
  ['ranking/components/RankingTable.tsx', 3, 'two notes and a menu'],
  ['ranking/components/RowMenu.tsx', 1, 'a menu'],
  [
    'ranking/components/SimpleSummary.tsx',
    2,
    'a note and the top-pick card, outlined in ink (Card has no variant yet)',
  ],
  ['shell/components/AppShell.tsx', 1, 'a warning note'],
  ['shell/components/WorkspaceSwitcher.tsx', 1, 'a popover menu'],
];

const FEATURES = 'apps/web/src/features/';
const STRING = /"[^"\n]*"|'[^'\n]*'|`[^`]*`/g;
const HAND_BUILT = (text: string) => /\brounded-card\b/.test(text) && /(?:^|[\s:"'`])border(?:-|[\s"'`])/.test(text);

/** Hand-built card class strings per file. */
const handBuilt = () => {
  const files = execFileSync('git', ['ls-files', '-z', FEATURES], { cwd: repoRoot, encoding: 'utf8' })
    .split('\0')
    .filter((file) => file.endsWith('.tsx') && !/\.test\.tsx$|\/generated\//.test(file));
  const found = new Map<string, number>();
  for (const file of files) {
    const count = (readFileSync(join(repoRoot, file), 'utf8').match(STRING) ?? []).filter(HAND_BUILT).length;
    if (count > 0) found.set(file.slice(FEATURES.length), count);
  }
  return found;
};

describe('Every card is the shared Card (AIV-P1-505)', () => {
  // SAFETY: mutation check: put `rounded-card border border-border` on a div in features/desk/components/ActionCards.tsx -> this test failed
  it('only the listed files hand-build a card-shaped box, and no more than listed', () => {
    const allowed = new Map(ALLOWED.map(([file, count]) => [file, count]));
    const over = [...handBuilt()].filter(([file, count]) => count > (allowed.get(file) ?? 0));
    expect(over).toEqual([]);
  });

  it('every listed exception still exists, with its exact count', () => {
    const found = handBuilt();
    const stale = ALLOWED.filter(([file, count]) => found.get(file) !== count).map(([file]) => file);
    expect(stale).toEqual([]);
  });
});
