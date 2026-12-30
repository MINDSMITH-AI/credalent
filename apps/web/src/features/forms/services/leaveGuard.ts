// "Leave without saving?" on Add a job (AIV-P1-481) and every form that guards unsaved changes (AIV-P1-568): the browser's own prompt for a reload, a closed tab or an address
// typed, and `onLink` for a click on a link to another page of the app (the sidebar, the breadcrumb), which never
// unloads the page. Returns the cleanup.
// shortcut: the browser's Back within the app is not intercepted (the App Router offers no way to); the draft is kept in
// this tab (draftStorage.ts), so coming back restores it; a master-data form, a job's interview rounds and the
// candidate's evidence page (AIV-P1-777, opened from My applications) have no kept draft, so Back leaves them. Intercept Back if
// Next.js adds a navigation guard.
const beforeUnload = (event: BeforeUnloadEvent) => event.preventDefault();

export function guardLeaving(onLink: (href: string) => void): () => void {
  const click = (event: MouseEvent) => {
    if (
      event.defaultPrevented ||
      event.button !== 0 ||
      event.metaKey ||
      event.ctrlKey ||
      event.shiftKey ||
      event.altKey
    )
      return;
    const link = event.target instanceof Element ? event.target.closest('a[href]') : null;
    if (!(link instanceof HTMLAnchorElement) || link.target === '_blank' || link.hasAttribute('download')) return;
    const to = new URL(link.href);
    if (to.origin !== window.location.origin || to.pathname === window.location.pathname) return;
    // Before the link's own handler: the app's router never starts the navigation.
    event.preventDefault();
    event.stopPropagation();
    onLink(to.pathname + to.search + to.hash);
  };
  window.addEventListener('beforeunload', beforeUnload);
  window.addEventListener('click', click, true);
  return () => {
    window.removeEventListener('beforeunload', beforeUnload);
    window.removeEventListener('click', click, true);
  };
}
