import { Label } from '@credalent/ui';
// Its own entry, not the barrel: the public pages are on a script budget and the barrel would carry the Select code.
import { LazySelect } from '@credalent/ui/lazy-select';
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
      <LazySelect id={id} value={value} onChange={(e) => onChoose(e.target.value as ThemeChoice)} className="w-32">
        {themeChoices.map((choice) => (
          <option key={choice} value={choice}>
            {labels[choice]}
          </option>
        ))}
      </LazySelect>
    </div>
  );
}
