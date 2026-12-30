'use client';

import { ToolbarSelect } from '@credalent/ui';
import { useState } from 'react';

/** A select with its label inside that submits with a GET form: the shared ToolbarSelect plus a hidden field. */
export function FormSelect({
  name,
  label,
  value: initial,
  options,
}: {
  name: string;
  label: string;
  value: string;
  options: { value: string; label: string }[];
}) {
  const [value, setValue] = useState(initial);
  return (
    <>
      <ToolbarSelect label={label} value={value} options={options} onValueChange={setValue} />
      {/* An empty value is dropped by the page, so a cleared filter leaves the URL clean. */}
      <input type="hidden" name={name} value={value} />
    </>
  );
}
