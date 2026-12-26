// A WebVTT transcript's timed lines (AIV-P2-099), read in the browser from an upload and on the worker from Teams
// (AIV-P2-100). Pure. Speaker labels are only ever held in memory: roles, not names, are stored.

/** One timed line of the file, with the speaker label it gives, or null with none. */
export type Cue = { speaker: string | null; startMs: number; endMs: number; text: string };

/** `hh:mm:ss.mmm`, `mm:ss.mmm`, `h:mm:ss` or `m:ss` as milliseconds; NaN when it is not a time. */
export function toMs(time: string): number {
  const match = /^(?:(\d{1,2}):)?(\d{1,2}):(\d{2})(?:[.,](\d{1,3}))?$/.exec(time.trim());
  if (!match) return Number.NaN;
  const [, h = '0', m = '0', s = '0', ms = '0'] = match;
  return ((Number(h) * 60 + Number(m)) * 60 + Number(s)) * 1000 + Number(ms.padEnd(3, '0'));
}

/**
 * Removes every `<...>` run in one linear pass, nested ones too: a stack of open positions, so `<scr<b>ipt>` goes whole
 * and no tag survives for a later step to read. A lone `<` or `>` stays. (`/<[^>]*>/g` is quadratic on 100,000 `<`.)
 */
export function stripTags(text: string): string {
  const out: string[] = [];
  const open: number[] = [];
  for (const char of text) {
    if (char === '<') open.push(out.length);
    const start = char === '>' ? open.pop() : undefined;
    if (start === undefined) out.push(char);
    else out.splice(start, out.length - start, '');
  }
  return out.join('');
}

/** A voice tag's speaker name (`<v.loud Ann>`); [^<>] keeps the match linear on stray openers. */
export const VOICE_TAG = /<v(?:\.[^\s<>]*)?\s([^<>]*)>/;

/** A cue's words without its tags, its escapes read back. */
export const plainText = (text: string) =>
  stripTags(text)
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .trim();

/**
 * A WebVTT file's cues with their times and speakers: a voice tag (`<v Speaker 2>`, Teams and Meet) or a leading
 * "Name: " (Zoom). Header, NOTE, STYLE and REGION blocks are dropped.
 */
export function vttToCues(vtt: string): Cue[] {
  return vtt
    .replace(/^﻿/, '')
    .replace(/\r\n?/g, '\n')
    .split(/\n{2,}/)
    .flatMap((block): Cue[] => {
      const lines = block.split('\n').filter((line) => line.trim() !== '');
      const timing = lines.findIndex((line) => line.includes('-->'));
      if (timing === -1) return [];
      const [start = '', end = ''] = (lines[timing] ?? '').split('-->').map((t) => t.trim().split(/\s/)[0] ?? '');
      const [startMs, endMs] = [toMs(start), toMs(end)];
      const raw = lines.slice(timing + 1).join(' ');
      if (Number.isNaN(startMs) || Number.isNaN(endMs) || endMs < startMs) return [];
      const voice = VOICE_TAG.exec(raw)?.[1]?.trim();
      let text = plainText(raw);
      let speaker = voice || null;
      if (!speaker) {
        const named = /^([^:]{1,40}):\s+(.+)$/.exec(text);
        if (named?.[1] && named[2]) [speaker, text] = [named[1].trim(), named[2]];
      }
      return text ? [{ speaker, startMs, endMs, text }] : [];
    });
}
