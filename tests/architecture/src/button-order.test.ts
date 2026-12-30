import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import ts from 'typescript';
import { describe, expect, it } from 'vitest';

const repoRoot = join(import.meta.dirname, '..', '..', '..');

/**
 * AIV-P2-243 (owner, 30 Dec 2026): right-aligned, Cancel first, the main button last. `ButtonRow`, `DialogFooter` and
 * `FormFooter` take the buttons by name and place them, so a feature never lays such a row out itself. Flagged: any
 * element whose own children hold a Cancel beside another button, or a main button before another one, and any button
 * handed to a shared footer as a child.
 */
/**
 * Rows that are not a dialog, confirm card, preview or form, and keep their own layout. Counted per file, so a second
 * one in the same file still fails.
 */
const ALLOWED: Record<string, number> = {
  // A status or locked page's two ways on, under its message.
  'apps/web/src/app/(marketing)/invite/page.tsx': 1,
  'apps/web/src/features/shell/components/SettingsLocked.tsx': 1,
  // A page header's actions.
  'apps/web/src/features/calibrate/components/Calibrate.tsx': 1,
  'apps/web/src/features/evidence-profile/components/Glance.tsx': 1,
  // Stacked in a column: the sign-in providers, and the job page's apply card.
  'apps/web/src/features/candidate-sign-in/components/CandidateSignInForm.tsx': 1,
  'apps/web/src/features/public-jobs/components/JobDetail.tsx': 1,
  // The gallery's row of button variants.
  'apps/web/src/features/gallery/components/Gallery.tsx': 1,
};

type Found = { main: boolean; cancel: boolean };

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
    const attributes = open.attributes.getText();
    if (tag === 'DialogClose') {
      return ts.isJsxElement(node) ? node.children.flatMap((child) => places(child, seen)) : [];
    }
    const isButton = tag === 'Button' || tag === 'LockedButton' || /buttonClassName\(/.test(attributes);
    if (!isButton) return [];
    return [
      {
        main: /variant="primary"|buttonClassName\('primary'/.test(attributes),
        cancel: /cancel/i.test(node.getText()),
      },
    ];
  };

  const lines: number[] = [];
  const visit = (node: ts.Node) => {
    if (ts.isJsxElement(node) || ts.isJsxFragment(node)) {
      const found = node.children.flatMap((child) => places(child, new Set()));
      const tag = ts.isJsxElement(node) ? node.openingElement.tagName.getText() : '';
      const wrong =
        ((tag === 'DialogFooter' || tag === 'FormFooter') && found.length > 0) ||
        (found.length > 1 && (found.some((b) => b.cancel) || found.slice(0, -1).some((b) => b.main)));
      if (wrong) lines.push(tree.getLineAndCharacterOfPosition(node.getStart()).line + 1);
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

  it('sees the rows it is there to stop', () => {
    expect(
      rows(`<div><Button variant="ghost">{t('cancel')}</Button><Button variant="primary">Save</Button></div>`),
    ).toBe(1);
    expect(rows(`<div><Button variant="primary">Save</Button>{more && <Button>Other</Button>}</div>`)).toBe(1);
    expect(rows(`<DialogFooter><Button>Close</Button></DialogFooter>`)).toBe(1);
    expect(rows(`<div><Button>Add</Button><Button variant="primary">Save</Button></div>`)).toBe(0);
    expect(
      rows(`<ButtonRow cancel={<Button>{t('cancel')}</Button>} main={<Button variant="primary">S</Button>} />`),
    ).toBe(0);
  });
});
