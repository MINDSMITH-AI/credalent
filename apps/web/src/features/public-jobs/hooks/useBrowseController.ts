import { useState } from 'react';
import type { JobCardData } from '../domain/jobs-list.ts';

export function useBrowseController(jobs: JobCardData[]) {
  const [selected, onSelect] = useState('');
  const [saved, setSaved] = useState<string[]>([]);
  const [onlySaved, onFilterSaved] = useState(false);
  const visible = onlySaved ? jobs.filter((job) => saved.includes(job.slug)) : jobs;
  return {
    visible,
    selected: visible.find((job) => job.slug === selected) ?? visible[0],
    saved,
    onlySaved,
    onSelect,
    onFilterSaved,
    onSave: (slug: string) =>
      setSaved((prev) => (prev.includes(slug) ? prev.filter((item) => item !== slug) : [...prev, slug])),
  };
}
