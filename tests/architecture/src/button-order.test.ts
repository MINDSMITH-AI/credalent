import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import ts from 'typescript';
import { describe, expect, it } from 'vitest';

const repoRoot = join(import.meta.dirname, '..', '..', '..');

/**
 * AIV-P2-243 (owner, 30 Dec 2026): right-aligned, Cancel first, the main button last. `ButtonRow`, `DialogFooter` and
 * `FormFooter` take the buttons by name and place them, so a feature lays no such row out itself. Flagged: an
 * element whose own children (each a button, or a plain element holding one) include a Cancel beside another button, or
 * a main button before another one; a main button in the `cancel` slot or a Cancel in another; and a button among a
 * shared footer's children, also through a constant or as a link styled with `buttonClassName`.
 *
 * AIV-P2-248: a decision pair is also flagged when the accepting action is drawn before the declining one, also in a
 * table cell or card, as two buttons, two trigger components (named `…Button`, `…Change`, `…ChangeClient`), two
 * `preview()` calls or two ButtonRow slots. It knows the two by a whole message key segment (`t('agree')`,
 * `t('noTo')`), a `change="approve"` prop or a `preview('refuse')` argument. A declining action with no accepting one
 * passes.
 *
 * shortcut: it reads the source and knows a button only by "cancel" in its source, `primary` in its variant and the
 * decision words above. These pass: a hand-made row in the right order with a primary and no Cancel (a left-aligned
 * "Decline", then primary "Save"); a wrong-ordered row with none of those words ("Submit now", "Close"; "Take back",
 * "Keep"); a key chosen inside the call (`t(ok ? 'agree' : 'refuse')`) or a template key; a `preview()` helper under
 * another name; a button inside a component wrapper such as Tooltip; a trigger component with another name or with
 * children; an answer held in a constant; a row split over components or mapped from data; and alignment. Check those
 * in review, and move to a render-level check if one slips through.
 *
 * ALLOWED holds what is not such a row, counted per file, so a second one in the same file still fails.
 */
const ALLOWED: Record<string, number> = {
  // Held until "Mark handled" has a preview (AIV-P2-248): it acts at once, so it does not take the safe place.
  'apps/web/src/features/ops/components/RoleRequestActions.tsx': 1,
  // Held until "No" has a confirmation (AIV-P2-248): it answers at once, so it does not take the safe place.
  'apps/web/src/features/members/components/JoinCard.tsx': 1,
  // A page header's or page summary's actions.
  'apps/web/src/features/ranking/components/RankingSummary.tsx': 1,
  'apps/web/src/features/calibrate/components/Calibrate.tsx': 1,
  'apps/web/src/features/evidence-profile/components/Glance.tsx': 1,
  // Stacked in a column: the sign-in providers, and the job page's apply card.
  'apps/web/src/features/candidate-sign-in/components/CandidateSignInForm.tsx': 1,
  'apps/web/src/features/sign-in/components/SignInForm.tsx': 1,
  'apps/web/src/features/sign-in/components/SignUpForm.tsx': 1,
  'apps/web/src/features/public-jobs/components/JobDetail.tsx': 1,
  // The gallery's row of button variants.
  'apps/web/src/features/gallery/components/Gallery.tsx': 1,
  // "Cancel Plus" is what that dialog does, so it is the main button; "Keep Plus" stands where Cancel does.
  'apps/web/src/features/candidate-plus/components/ManagePlus.tsx': 1,
  // "Keep this time" answers the clash warning, inside the message above the footer's buttons.
  'apps/web/src/features/interviews/components/ScheduleDialog.tsx': 1,
};

type Found = { main: boolean; cancel: boolean };

// A decision's two answers, by the message key or the value that names them (AIV-P2-248).
const answer = (words: string) =>
  new RegExp(`(?:\\bt\\w*\\(\\s*'(?:\\w+\\.)*|\\bchange="|\\bpreview\\(\\s*')(?:${words})(?:Label|To)?(?=['".])`);
const ACCEPT = answer('agree|accept|approve|allow|yes|handle');
const DECLINE = answer('refuse|decline|reject|deny|no');

const SHARED = new Set(['ButtonRow', 'DialogFooter', 'FormFooter']);
const BUTTONS = new Set(['Button', 'IconButton', 'LockedButton', 'Submit', 'button']);

type Answer = 'accept' | 'decline' | null;

const answered = (text: string): Answer => (DECLINE.test(text) ? 'decline' : ACCEPT.test(text) ? 'accept' : null);

const acceptFirst = (found: Answer[]) => {
  const accept = found.indexOf('accept');
  return accept >= 0 && found.lastIndexOf('decline') > accept;
};

/** ButtonRow's slots in the order it draws them: an accepting answer in an earlier one than a declining one. */
const swapped = (open: ts.JsxOpeningLikeElement) =>
  acceptFirst(
    ['start', 'cancel', 'secondary', 'main'].map((slot) =>
      answered(
        open.attributes.properties.find((p) => ts.isJsxAttribute(p) && p.name.getText() === slot)?.getText() ?? '',
      ),
    ),
  );

function offendingRows(file: string, source: string): number[] {
  const tree = ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  // `const cancel = <Button …>`, then `{cancel}` in a row, is still a row.
  const consts = new Map<string, ts.Expression>();
  const declare = (node: ts.Node) => {
    if (ts.isVariableDeclaration(node) && ts.isIdentifier(node.name) && node.initializer) {
      consts.set(node.name.text, node.initializer);
    }
    ts.forEachChild(node, declare);
  };
  declare(tree);

  /** The buttons a child draws, one entry per place in the row: a ternary's two arms share one. */
  const places = (node: ts.Node, seen: Set<string>): Found[] => {
    if (ts.isJsxExpression(node)) return node.expression ? places(node.expression, seen) : [];
    if (ts.isParenthesizedExpression(node)) return places(node.expression, seen);
    if (ts.isBinaryExpression(node)) return places(node.right, seen);
    if (ts.isConditionalExpression(node)) {
      const arms = [...places(node.whenTrue, seen), ...places(node.whenFalse, seen)];
      if (arms.length === 0) return [];
      return [{ main: arms.some((a) => a.main), cancel: arms.some((a) => a.cancel) }];
    }
    if (ts.isIdentifier(node)) {
      const value = consts.get(node.text);
      return value && !seen.has(node.text) ? places(value, new Set(seen).add(node.text)) : [];
    }
    if (ts.isJsxFragment(node)) return node.children.flatMap((child) => places(child, seen));
    if (!ts.isJsxElement(node) && !ts.isJsxSelfClosingElement(node)) return [];
    const open = ts.isJsxElement(node) ? node.openingElement : node;
    const tag = open.tagName.getText();
    // Its own `variant`, `className` and `type` only: a prop holding a link must not make its element a button.
    const own = (name: string) =>
      open.attributes.properties.find((p) => ts.isJsxAttribute(p) && p.name.getText() === name)?.getText() ?? '';
    const children = ts.isJsxElement(node) ? [...node.children] : [];
    if (tag === 'DialogClose') return children.flatMap((child) => places(child, seen));
    const linkButton = /buttonClassName\(/.test(own('className'));
    if (BUTTONS.has(tag) || linkButton || (tag === 'input' && /"(submit|button|reset)"/.test(own('type')))) {
      return [
        {
          // A computed variant that can be primary counts as main.
          main: /^variant=(?:"primary"|\{[\s\S]*'primary')|buttonClassName\([^)]*'primary'/.test(
            linkButton ? own('className') : own('variant'),
          ),
          cancel: /cancel/i.test(node.getText()),
        },
      ];
    }
    // A plain element holding nothing but one button (a span, a form around it) stands for that button.
    if (!/^[a-z]/.test(tag)) return [];
    const inside = children
      .filter((child) => !(ts.isJsxText(child) && !child.text.trim()) && !/type="hidden"/.test(child.getText()))
      .filter((child) => !(ts.isJsxExpression(child) && !child.expression))
      .map((child) => places(child, seen));
    return inside.every((found) => found.length > 0) && inside.flat().length === 1 ? inside.flat() : [];
  };

  /** Any button anywhere under a node: a shared footer's children are its messages, never its buttons. */
  const holdsButton = (node: ts.Node): boolean =>
    // `places` follows a constant and knows a styled link; the tag alone finds a button beside other content.
    places(node, new Set()).length > 0 ||
    ((ts.isJsxOpeningElement(node) || ts.isJsxSelfClosingElement(node)) && BUTTONS.has(node.tagName.getText())) ||
    (ts.forEachChild(node, (child) => holdsButton(child) || undefined) ?? false);

  /** A slot holding what belongs elsewhere: a main button named `cancel`, or a Cancel named anything else. */
  const wrongSlot = (open: ts.JsxOpeningLikeElement) =>
    open.attributes.properties.some((property) => {
      if (!ts.isJsxAttribute(property) || !property.initializer) return false;
      const slot = property.name.getText();
      if (!['start', 'cancel', 'secondary', 'main'].includes(slot)) return false;
      return places(property.initializer, new Set()).some((b) => (slot === 'cancel' ? b.main : b.cancel));
    });

  /** What a child answers, if it is one button, a trigger component or a `preview()` call. */
  const answers = (node: ts.Node): Answer => {
    const trigger =
      places(node, new Set()).length === 1 ||
      (ts.isJsxSelfClosingElement(node) && /(Button|Change|ChangeClient)$/.test(node.tagName.getText())) ||
      (ts.isJsxExpression(node) && !!node.expression && node.expression.getText().startsWith('preview('));
    return trigger ? answered(node.getText()) : null;
  };

  const lines: number[] = [];
  const flag = (node: ts.Node) => lines.push(tree.getLineAndCharacterOfPosition(node.getStart()).line + 1);
  const visit = (node: ts.Node) => {
    if ((ts.isJsxOpeningElement(node) || ts.isJsxSelfClosingElement(node)) && SHARED.has(node.tagName.getText())) {
      if (wrongSlot(node) || swapped(node)) flag(node);
    }
    if (ts.isJsxElement(node) || ts.isJsxFragment(node)) {
      const tag = ts.isJsxElement(node) ? node.openingElement.tagName.getText() : '';
      // A wrapper or fragment that is a row by itself is flagged where it is, not again on its parent.
      const drawn = node.children.map((child) => places(child, new Set())).filter((found) => found.length > 0);
      const found = drawn.flat();
      const wrong = SHARED.has(tag)
        ? node.children.some(holdsButton)
        : acceptFirst(node.children.map(answers)) ||
          (drawn.length > 1 && (found.some((b) => b.cancel) || found.slice(0, -1).some((b) => b.main)));
      if (wrong) flag(node);
    }
    ts.forEachChild(node, visit);
  };
  visit(tree);
  return lines;
}

const tracked = () =>
  execFileSync('git', ['ls-files', '-z', '-co', '--exclude-standard', 'apps/web/src', 'packages/ui/src'], {
    cwd: repoRoot,
    encoding: 'utf8',
  })
    .split('\0')
    .filter((file) => file.endsWith('.tsx') && !file.endsWith('.test.tsx'));

const rows = (jsx: string) => offendingRows('x.tsx', `const x = ${jsx};`).length;

describe('The button order cannot drift (AIV-P2-243)', () => {
  // SAFETY: mutation check: MeetingLinkDialog's footer put back to Cancel and Save as children -> this test failed and
  // named the file
  it('no screen lays out a Cancel or main-button row by hand', () => {
    const misses = tracked().flatMap((file) => {
      const lines = offendingRows(file, readFileSync(join(repoRoot, file), 'utf8'));
      return lines.length === (ALLOWED[file] ?? 0) ? [] : [`${file}: lines ${lines.join(', ') || 'none'}`];
    });
    expect(misses).toEqual([]);
  });

  it('every allowed file still exists', () => {
    const files = new Set(tracked());
    expect(Object.keys(ALLOWED).filter((file) => !files.has(file))).toEqual([]);
  });

  // SAFETY: mutation check: SettingsLocked's primary link put first again -> the sweep above failed and named the
  // file; SupportAccessCard's "Approve" put before "Refuse" again -> the same
  it('sees a decision pair with the accepting action first', () => {
    const agree = `<Button>{t('agree')}</Button>`;
    const refuse = `<Button>{t('refuse')}</Button>`;
    const bad = {
      'two buttons': `<div>${agree}${refuse}</div>`,
      'by their labels': `<div><Button aria-label={t('yesTo', { person })}>A</Button><Button aria-label={t('noTo')}>B</Button></div>`,
      'two components': `<div><StatusChange change="approve" /><StatusChange change="reject" /></div>`,
      'two calls': `<div>{preview('approve', 'primary')}{preview('refuse', 'secondary')}</div>`,
      'a component for the declining one': `<div><Button>{t('handle')}</Button><ReasonedChange labels={{ open: t('decline.open') }} /></div>`,
      'accept named cancel': `<ButtonRow cancel={${agree}} main={${refuse}} />`,
      'decline named main': `<ButtonRow secondary={${agree}} main={${refuse}} />`,
    };
    for (const [name, jsx] of Object.entries(bad)) expect(rows(jsx), name).toBeGreaterThan(0);
    expect(rows(`<div>${refuse}${agree}</div>`)).toBe(0);
    expect(rows(`<ButtonRow cancel={${refuse}} main={${agree}} />`)).toBe(0);
    expect(rows(`<div><Button>{t('notifications')}</Button><Button>{t('noGaps')}</Button></div>`)).toBe(0);
    // A dialog that only declines, radios that answer a question, and "noName", which is no "no".
    const dialog = `<DialogFooter cancel={<Button>{t('cancel')}</Button>} main={<Button variant="primary">{t('decline.confirm')}</Button>} />`;
    expect(rows(dialog)).toBe(0);
    expect(rows(`<div><Radio label={t('yes')} /><Radio label={t('no')} /></div>`)).toBe(0);
    expect(rows(`<div><Button>{t('agree')}</Button><Button>{t('noName')}</Button></div>`)).toBe(0);
  });

  it('sees the rows it is there to stop', () => {
    const cancel = `<Button variant="ghost">{t('cancel')}</Button>`;
    const primary = `<Button variant="primary">Save</Button>`;
    const bad = {
      'Cancel beside a button': `<div>${cancel}<Button>Save</Button></div>`,
      'main before another': `<div>${primary}{more && <Button>Other</Button>}</div>`,
      'main in a wrapper': `<div><span>${primary}</span>${cancel}</div>`,
      'a form around a button': `<div><form><input type="hidden" />${primary}</form>${cancel}</div>`,
      'a Submit component': `<div><Submit>Save</Submit>${cancel}</div>`,
      'a submit button': `<div><Button type="submit">Save</Button>${cancel}</div>`,
      'native buttons': `<div><button type="submit">Save</button><button>{t('cancel')}</button></div>`,
      'an IconButton as Cancel': `<div><IconButton label={t('cancel')} />${primary}</div>`,
      'a computed variant': `<div><Button variant={a ? 'primary' : 'ghost'}>Yes</Button><Button>No</Button></div>`,
      'main named cancel': `<ButtonRow cancel={${primary}} />`,
      'Cancel named secondary': `<DialogFooter secondary={${cancel}} />`,
      'Cancel named main': `<FormFooter main={${cancel}} />`,
      'a main link': `<div><Link className={buttonClassName('primary')}>Go</Link>${cancel}</div>`,
      'a button as a child': `<DialogFooter><Button>Close</Button></DialogFooter>`,
      'a constant as a child': `null; const btn = <Button>Go</Button>; const y = <DialogFooter>{btn}</DialogFooter>`,
      'a styled link as a child': `<DialogFooter><Link className={buttonClassName()}>Go</Link></DialogFooter>`,
      'a styled link deeper in a child': `<DialogFooter><p>Why <a className={buttonClassName()}>Go</a></p></DialogFooter>`,
      'a button deeper in a child': `<DialogFooter><div><p>Why</p><Button>Keep</Button></div></DialogFooter>`,
    };
    for (const [name, jsx] of Object.entries(bad)) expect(rows(jsx), name).toBeGreaterThan(0);
    expect(rows(`<div><Button>Add</Button>${primary}</div>`)).toBe(0);
    expect(rows(`<ButtonRow cancel={${cancel}} main={${primary}} />`)).toBe(0);
    expect(rows(`<div><p>Lead ${primary}</p>${cancel}</div>`)).toBe(0);
    expect(rows(`<div><Empty action={<Link className={buttonClassName('primary')} />} />${cancel}</div>`)).toBe(0);
  });
});
