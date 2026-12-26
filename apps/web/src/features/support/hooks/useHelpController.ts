import { useState } from 'react';

/** The search over the common answers: only what is typed; the answers are filtered in the view. */
export function useHelpController() {
  const [query, setQuery] = useState('');
  return { query, onQueryChange: setQuery };
}
