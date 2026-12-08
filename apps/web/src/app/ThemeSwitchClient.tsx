'use client';

import { ThemeSwitch, useThemeChoice, type ThemeChoice, type ThemeSwitchProps } from '@/features/shell';

/** The public footer's theme switch with its controller; the server passes the cookie's choice and the labels. */
export function ThemeSwitchClient({ initial, labels }: { initial: ThemeChoice; labels: ThemeSwitchProps['labels'] }) {
  const { choice, onChoose } = useThemeChoice(initial);
  return <ThemeSwitch labels={labels} value={choice} onChoose={onChoose} />;
}
