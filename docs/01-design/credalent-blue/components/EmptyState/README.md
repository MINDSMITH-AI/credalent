# EmptyState

What a list, table or card shows when it has nothing, is loading, or failed.

You provide: an icon tile, a title naming what is missing, one sentence on how it fills up, and the one action that fills it.

- **Empty**: neutral tile, title "No candidates yet", one primary button. No illustration, no exclamation mark.
- **Loading**: skeleton bars (`cr-skel`) in the shape of the content, `aria-busy="true"`. No spinner for anything over a second.
- **Error**: a red tile, what failed, a "Try again" button, and whether anything was lost.
- **No results** (after a filter): say which filter and offer "Clear filters" as a link.
