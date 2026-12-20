import { Label } from '@credalent/ui';
// shortcut: not Select; the public pages' script budget cannot carry Radix Select, so this opens below in Chrome 135+ only and keeps the platform popup elsewhere; use Select when the budget allows or Safari and Firefox support base-select (AIV-P1-696).
import { NativeSelect } from '@credalent/ui/native-select';
import { useId } from 'react';
import { themeChoices, type ThemeChoice } from '../domain/shell.ts';

export type ThemeSwitchProps = {
  labels: { legend: string } & Record<ThemeChoice, string>;
  value: ThemeChoice;
  onChoose: (choice: ThemeChoice) => void;
};

/** The footer's theme choice (AIV-P1-355): System follows the device, Light and Dark are kept in the theme cookie. */
export function ThemeSwitch({ labels, value, onChoose }: ThemeSwitchProps) {
  const id = useId();
  return (
    <div className="flex items-center gap-2">
      <Label htmlFor={id} className="font-normal text-text-2">
        {labels.legend}
      </Label>
      <NativeSelect id={id} value={value} onChange={(e) => onChoose(e.target.value as ThemeChoice)} className="w-32">
        {themeChoices.map((choice) => (
          <option key={choice} value={choice}>
            {labels[choice]}
          </option>
        ))}
      </NativeSelect>
    </div>
  );
}
