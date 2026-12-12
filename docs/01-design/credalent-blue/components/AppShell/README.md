# AppShell

The recruiter and admin frame: a 224px sidebar, a 76px top bar, and a page area with a 36px gutter.

You provide the nav groups (an uppercase eyebrow and up to five items each), the workspace name, and the page. Mark the current item with `aria-current="page"`.

- The sidebar is `surface` with a hairline; the page is `bg`. The active item is `brand-subtle` with `brand-text`, bold.
- Page header: one `title`, one line of `text-3` context under it, actions on the right with one primary.
- Tabs (`cr-tabs`) filter one page; they never replace the sidebar.
- Below 1200px the sidebar collapses to icons; below 768px it becomes a bottom sheet. For Arabic the whole shell mirrors (the CSS uses logical properties).
