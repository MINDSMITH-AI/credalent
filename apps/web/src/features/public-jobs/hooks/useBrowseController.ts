import { useEffect, useState } from 'react';
import { MAX_SAVED, type JobCardData } from '../domain/jobs-list.ts';
import { loadSavedJobs } from '../services/loadSavedJobs.ts';
import { readSavedSlugs, writeSavedSlugs } from '../services/savedJobs.ts';

export function useBrowseController(jobs: JobCardData[]) {
  const [selected, onSelect] = useState('');
  const [saved, setSaved] = useState<string[]>([]);
  // The server's cards of the saved jobs, and those saved since, held while the page is open.
  const [cards, setCards] = useState<JobCardData[]>([]);
  const [savedLoad, setSavedLoad] = useState<'loading' | 'failed' | 'ready'>('ready');
  const [onlySaved, onFilterSaved] = useState(false);
  // After the first render, so the server and browser renders match: sessionStorage exists only in the browser.
  useEffect(() => {
    const asked = readSavedSlugs().slice(-MAX_SAVED);
    if (asked.length === 0) return;
    // oxlint-disable-next-line react/set-state-in-effect -- syncs from sessionStorage, which the server render cannot read
    setSaved(asked);
    setSavedLoad('loading');
    loadSavedJobs(asked).then(
      (found) => {
        setCards((held) => [...held, ...found]);
        setSavedLoad('ready');
        // A job that has closed since is no longer a bookmark.
        const gone = new Set(asked.filter((slug) => !found.some((job) => job.slug === slug)));
        setSaved((current) => {
          const next = current.filter((slug) => !gone.has(slug));
          writeSavedSlugs(next);
          return next;
        });
      },
      () => setSavedLoad('failed'),
    );
  }, []);
  // Every saved job, whatever the search and filters leave out; the page's card where it has one.
  const visible = onlySaved
    ? saved.flatMap((slug) => jobs.find((job) => job.slug === slug) ?? cards.find((job) => job.slug === slug) ?? [])
    : jobs;
  return {
    visible,
    selected: visible.find((job) => job.slug === selected) ?? visible[0],
    saved,
    savedLoad,
    onlySaved,
    onSelect,
    onFilterSaved,
    onSave: (slug: string) => {
      const next = saved.includes(slug) ? saved.filter((s) => s !== slug) : [...saved, slug].slice(-MAX_SAVED);
      setSaved(next);
      setCards((held) => [...held, ...jobs.filter((job) => job.slug === slug)]);
      writeSavedSlugs(next);
    },
  };
}
