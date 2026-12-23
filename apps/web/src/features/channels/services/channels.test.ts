import { CHANNEL_DAILY_CAP, CHANNEL_WORDING_KEY, MAX_ADD_WAITING } from '@credalent/intake';
import { intlConfig } from '@credalent/i18n';
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { DAILY_CAP, MAX_ADD } from '../domain/channels.ts';

// The values the page repeats, as it may not import them (node:crypto) or must not take them from the browser.
describe('the channel page keeps to intake', () => {
  it('adds no more at once than intake takes', () => {
    expect(MAX_ADD).toBe(MAX_ADD_WAITING);
  });

  it('shows the cap intake enforces', () => {
    expect(DAILY_CAP).toBe(CHANNEL_DAILY_CAP);
  });

  it('sends the wording key intake accepts, and its words are those the card shows', async () => {
    expect(readFileSync(new URL('./channels.ts', import.meta.url), 'utf8')).toContain(`'${CHANNEL_WORDING_KEY}'`);
    const { messages } = await intlConfig('en', 'Asia/Dubai');
    const wording = (messages as unknown as { channels: { rightToProcess: { v1: string } } }).channels.rightToProcess
      .v1;
    expect(wording).toBe(
      'I am responsible for having the right to process the CVs that arrive through this channel for {title}.',
    );
  });
});
