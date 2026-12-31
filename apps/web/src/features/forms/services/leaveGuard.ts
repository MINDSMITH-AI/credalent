// "Leave without saving?" on Add a job (AIV-P1-481) and every form that guards unsaved changes (AIV-P1-568): the browser's own prompt for a reload, a closed tab or an address
// typed, and `onLink` for a click on a link to another page of the app (the sidebar, the breadcrumb), which never
// unloads the page. Returns the cleanup.
// The browser's Back is `guardBack` below. shortcut: Add a job and a scorecard do not use it, since their draft is kept and
// coming back restores it; give them `useLeaveGuard` if they ever stop keeping one.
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

const HELD = 'leaveGuard';
const held = () => Boolean((window.history.state as Record<string, unknown> | null)?.[HELD]);
// The router's own state is copied, so it reads the entry as this same page and loads nothing.
const hold = () => window.history.pushState({ ...window.history.state, [HELD]: true }, '');

/**
 * The browser's Back within the app, which the App Router offers no way to stop: while a form is dirty its page holds a
 * second history entry (`arm`), so Back first lands on the same page, where `onBack` asks. `leave` then goes where Back
 * was going. A held entry of a form that is clean again is stepped over, so Back never seems to do nothing; it is not
 * removed on save, as that would race with the page the save opens.
 * shortcut: a jump over several entries at once (a long press on Back) leaves without asking, as how far to jump back is
 * not known; use the Navigation API once every supported browser has it.
 */
export function guardBack(isDirty: () => boolean, onBack: () => void) {
  const page = window.location.pathname;
  // Also after coming back to a held entry from another page.
  let armed = held();
  const popped = () => {
    // No state: a link within the page ("Skip to content") adds an entry of its own, and nobody leaves.
    if (!armed || !window.history.state || held() || window.location.pathname !== page) return;
    if (isDirty()) {
      hold();
      onBack();
      return;
    }
    armed = false;
    window.history.back();
  };
  window.addEventListener('popstate', popped);
  return {
    arm: () => {
      // Armed is enough: a refresh of the page's data drops the mark from the entry, not the entry.
      if (!armed && !held()) hold();
      armed = true;
    },
    leave: () => {
      armed = false;
      window.history.go(-2);
    },
    stop: () => window.removeEventListener('popstate', popped),
  };
}
