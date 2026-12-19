# DataTable

Tables list comparable records: candidates, jobs, invoices, audit entries.

Markup: a `cr-table` inside a `cr-card`. You provide columns (at most seven on desktop), rows, the default sort, and one row action.

- Header cells are `surface-subtle`, 14px bold (`text-label`, DESIGN.md); body rows are 13px (`text-meta`) with a hairline between them. A date, time, number or short status column is `nowrap`; row actions are one icon button plus the `Menu`. No zebra stripes, no vertical rules.
- Numbers align to the start with tabular figures and always carry a unit ("72 / 100"). Scores show the bar beside the number.
- The first column identifies the record (avatar and name, bold). The last column holds one link.
- Sortable headers carry `aria-sort` and the sort icon. Filters live above the table as tabs or chips.
- Below 768px each row becomes a card: identifier on top, then label–value pairs.
- Empty, loading and error states replace the body (see EmptyState).
- **Row actions** (`cr-actions`) are the last column, the same in every table: icon-only buttons, never text links. Each has an accessible name that starts with its words and names the row ("Open Sara Al Qahtani") and a tooltip on hover and focus. 44px; 36px in dense tables with a fine pointer. The column header is read but not drawn. Never the page's primary action.
