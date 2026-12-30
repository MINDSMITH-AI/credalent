// Credalent's own lint rules, loaded by oxlint as a JS plugin (web.json `jsPlugins`).

import { readFileSync } from 'node:fs';

// shortcut: matches by name, not type (oxlint has no type information), so a value copied to another variable first
// is missed; switch to a type-aware rule when oxlint gains one.
const METRIC = /(?:metric|actual|baseline|projection)$/i;

const nameOf = (node) =>
  node.type === 'Identifier' ? node.name : node.type === 'MemberExpression' && !node.computed ? node.property.name : '';

/**
 * AGENTS.md 1.7, AIV-P2-024: a metric's figure is rendered only with its basis, through `formatMetric` and the
 * value-basis marker from `@credalent/ui` (`Kpi`, `ValueBasis`), so a number never shows without saying whether it
 * was observed, a baseline or a projection. Reports `metric.value` (or `.actual.value`, `.baseline.value`,
 * `.projection.value`) read anywhere inside a JSX expression.
 */
const metricValueWithBasis = {
  meta: {
    type: 'problem',
    messages: {
      bare: 'Render a metric with formatMetric and the value-basis marker from @credalent/ui, never its value alone (AGENTS.md 1.7).',
    },
  },
  create(context) {
    return {
      MemberExpression(node) {
        if (node.computed || node.property.name !== 'value' || !METRIC.test(nameOf(node.object))) return;
        for (let up = node.parent; up; up = up.parent)
          if (up.type === 'JSXExpressionContainer') return context.report({ node, messageId: 'bare' });
      },
    };
  },
};

// AIV-P1-530: one type scale, one set of radii and three control heights. A class in a string is checked as written.
const START = String.raw`(?:^|[\s:!'"])`;
const STYLE = [
  // text-[16px], leading-[1.15], rounded-[9px], border-[1.5px], ring-[...]: use a theme token (styles.css).
  [
    'arbitrary',
    new RegExp(`${START}(?:text|leading|tracking|font|rounded(?:-[a-z]{1,2})?|border(?:-[xytblrse]{1,2})?|ring)-\\[`),
  ],
  // Inter ships Regular and Bold; other weight names and Tailwind's default sizes are off the scale.
  ['weight', new RegExp(`${START}font-(?:thin|extralight|light|medium|semibold|extrabold|black)(?![\\w-])`)],
  ['size', new RegExp(`${START}text-(?:xs|sm|base|lg|xl|[2-9]xl)(?![\\w-])`)],
  // 44 px (h-11) everywhere, 52 (Button size="large") on public pages. 36 px is Button size="compact" only.
  ['height', new RegExp(`${START}(?:min-)?h-(?:9|10|12)(?![\\w./-])`)],
];
// AIV-P1-694: a text-* class that is no token (text-h3) is dropped by Tailwind, so the heading renders at body size.
// The tokens are read from the theme itself, so a new token is allowed as soon as it exists.
const THEME = ['../../../ui/src/styles.css', '../../../tokens/tokens.css']
  .map((path) => readFileSync(new URL(path, import.meta.url), 'utf8'))
  .join('\n');
const TEXT_TOKENS = new Set([
  ...[...THEME.matchAll(/--(?:text|color)-([a-z0-9-]+?)(?:--[a-z-]+)?\s*:/g)].map((m) => m[1]),
  // Tailwind's own text utilities that are not sizes or colours (sizes are the 'size' rule's).
  'left',
  'center',
  'right',
  'justify',
  'start',
  'end',
  'wrap',
  'nowrap',
  'balance',
  'pretty',
  'ellipsis',
  'clip',
  'inherit',
  'current',
  'transparent',
  'black',
  'white',
  'xs',
  'sm',
  'base',
  'lg',
  'xl',
]);
const TEXT_CLASS = new RegExp(`${START}text-([a-z][a-z0-9-]*?)(?:\\/\\d+)?(?=[\\s'"\`]|$)`, 'g');
const unknownText = (text) =>
  [...text.matchAll(TEXT_CLASS)].some(([, name]) => !TEXT_TOKENS.has(name) && !/^[2-9]xl$/.test(name));
// AIV-P1-695: gaps, padding and margins sit on the spacing scale, never on a fraction of a step (gap-1.5, -mt-0.75).
// shortcut: whole steps off the scale (gap-7, px-10) pass, add them when DESIGN.md says what replaces 28 and 40 px.
const SPACING = new RegExp(`${START}(-?(?:gap|space|scroll-[mp]|[mp])(?:-?[xytrbles])?-)(\\d*\\.\\d+)(?![\\w.])`, 'g');
const STEPS = [12, 9, 8, 6, 5, 4, 3, 2, 1];
/** The closest step on the scale; halfway goes up (6 px to 8 px). */
const nearestStep = (step) => STEPS.reduce((a, b) => (Math.abs(b - step) < Math.abs(a - step) ? b : a));
/** Sizes inside the shared components come from the design system (Chip, Button large). */
const UI_PACKAGE = /packages\/ui\//;
// On a control itself, any other height is off too: 32, 56, an arbitrary one or a `size-` under 44.
const CONTROLS = new Set(['button', 'input', 'select', 'summary', 'a', 'Button', 'Input', 'Select', 'Link']);
const OFF_HEIGHT = new RegExp(
  `${START}(?:(?:min-)?h-(?:\\[|(?:[4-9]|10|12|13|14|15|16)(?![\\w./-]))|size-(?:[7-9]|10)(?![\\w./-]))`,
);
/** The one file that may shrink a button, and only inside a dense table. */
const BUTTON = /packages\/ui\/src\/Button\.tsx$/;
/** The website, sign-in and candidate-site features: the only places a 52 px button is used. */
const PUBLIC =
  /features\/(?:marketing-home|sign-in|workspace-signup|candidate-[a-z-]+|public-jobs|legal-pages|delete-data|oauth-consent|evidence-portal|interview-join|join|pick-time|live-task|decision-pack\/components\/ClientPage|status-page|gallery)/;

const uiScale = {
  meta: {
    type: 'problem',
    messages: {
      arbitrary: 'Use a type-scale or radius token from @credalent/ui, not an arbitrary value (DESIGN.md).',
      weight: 'Use font-bold or font-normal: Inter ships two weights (DESIGN.md).',
      size: 'Use the type scale (text-meta, text-body, text-card ...), not a Tailwind size (DESIGN.md).',
      height: 'Controls are 44 px (h-11); 36 px only in a dense table, through Button size="compact" (DESIGN.md).',
      token:
        'Not a theme token, so Tailwind drops it: use text-title, text-section, text-card, a text colour token ... (DESIGN.md).',
      spacing: '{{found}} is off the spacing scale, use {{nearest}} (DESIGN.md).',
      large: 'The 52 px large button is for the website and sign-in pages only (DESIGN.md).',
    },
  },
  create(context) {
    // A test may name the class it proves absent.
    if (/\.test\.tsx?$/.test(context.filename)) return {};
    const check = (node, raw) => {
      const text = BUTTON.test(context.filename) ? raw.replaceAll('in-data-dense:pointer-fine:h-9', '') : raw;
      for (const [messageId, pattern] of STYLE) if (pattern.test(text)) context.report({ node, messageId });
      if (unknownText(text)) context.report({ node, messageId: 'token' });
      if (!UI_PACKAGE.test(context.filename))
        for (const [, utility, step] of text.matchAll(SPACING))
          context.report({
            node,
            messageId: 'spacing',
            data: { found: utility + step, nearest: utility + nearestStep(Number(step)) },
          });
    };
    const publicFile = PUBLIC.test(context.filename);
    return {
      Literal(node) {
        if (typeof node.value === 'string') check(node, node.value);
      },
      TemplateElement(node) {
        check(node, node.value.raw);
      },
      JSXAttribute(node) {
        if (node.name.name === 'className' && CONTROLS.has(node.parent.name.name)) {
          const value = context.sourceCode.getText(node.value);
          // A checkbox or radio is drawn small on purpose; its label is the 44 px target.
          const boxed = !node.parent.attributes.some((a) => /checkbox|radio/.test(a.value?.value ?? ''));
          if (boxed && OFF_HEIGHT.test(value)) context.report({ node, messageId: 'height' });
        }
        if (!publicFile && node.name.name === 'size' && node.value?.value === 'large')
          context.report({ node, messageId: 'large' });
      },
    };
  },
};

export default {
  meta: { name: 'credalent' },
  rules: { 'metric-value-with-basis': metricValueWithBasis, 'ui-scale': uiScale },
};
