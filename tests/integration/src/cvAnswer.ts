import type { AiProvider } from '@credalent/ai';
import type { MockLanguageModelV4 } from 'ai/test';

// A fake model for `evidence.parseCv`, which cites a CV by line number (AIV-P1-793): a test says the CV's words, and the
// model points at the lines of its request that hold them. Words no line holds get a line the CV does not have.

type Words = {
  statements?: string[];
  skills?: string[];
  /** A role, its dates as the model writes them, and the CV text those stand on (the dates themselves by default). */
  work?: [string, string | null, string?][];
  contact?: { emails: string[]; phones: string[] };
};

/** What the fake model answers, for a provider wrapped in `citingLines`. */
export const cvAnswer = (words: Words) => JSON.stringify({ words });

const flat = (text: string) => text.replace(/\s+/g, ' ');

const opens = (line: string) => line.split(' ').slice(0, 3).join(' ');

function pointAt(prompt: unknown, { words }: { words: Words }): string {
  const shown = [...JSON.stringify(prompt).matchAll(/(?<=\\n)\d+\| (.*?)(?=\\n)/g)].map((m) =>
    flat(JSON.parse(`"${m[1] ?? ''}"`) as string),
  );
  const lines = (quote: string) => {
    for (let length = 1; length <= shown.length; length++)
      for (let i = 0; i + length <= shown.length; i++)
        if (
          shown
            .slice(i, i + length)
            .join(' ')
            .includes(flat(quote))
        )
          return { opens: opens(shown[i] ?? ''), line: i + 1, lastLine: i + length };
    return { opens: opens(quote), line: shown.length + 1, lastLine: shown.length + 1 };
  };
  return JSON.stringify({
    contact: words.contact ?? { emails: [], phones: [] },
    workHistory: (words.work ?? []).map(([role, dates, quote]) => ({
      ...lines(role),
      dates: dates && { text: dates, ...lines(quote ?? dates) },
    })),
    skills: (words.skills ?? []).map((skill) => ({ skill, line: lines(skill).line })),
    statements: (words.statements ?? []).map(lines),
    brokenWords: [],
  });
}

/** `provider`, each `cvAnswer` it gives turned into line numbers of the request it answers; any other answer as it is. */
export const citingLines = (provider: AiProvider): AiProvider => ({
  ...provider,
  languageModel: (deployment) => {
    const model = provider.languageModel(deployment) as MockLanguageModelV4;
    const generate = model.doGenerate.bind(model);
    return Object.assign(model, {
      doGenerate: async (options: Parameters<typeof generate>[0]) => {
        const result = await generate(options);
        const content = result.content.map((part) =>
          part.type === 'text' && part.text.startsWith('{"words":')
            ? { ...part, text: pointAt(options.prompt, JSON.parse(part.text) as { words: Words }) }
            : part,
        );
        return { ...result, content };
      },
    });
  },
});
