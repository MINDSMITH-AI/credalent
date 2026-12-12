# Table

The data table for lists of records: invoices, workspaces, candidates, audit entries. `.cr-table` inside a Card, under a head that carries the count, the filters and the one create action.

- **Head above the table:** a title with a one-line summary ("32 invoices. One is overdue."), a SegmentedControl of filters with their counts, and one primary Button.
- **The table:** wrap it in a `div` with `overflow-x: auto` and give the table a `min-width`, so it scrolls sideways on narrow screens instead of squeezing. Header cells are `th scope="col"` with a width; the first cell of each row is `th scope="row"` holding the record's number or name in bold, set back to `surface`, `text` and 14px.
- **Cells:** a workspace or person is an Avatar with a bold name; amounts align to the end with their currency ("AED 1,900.50") and tabular figures; dates are short ("3 Dec"); state is a Chip; the row's action is a Link ("Open") in the last column. A second line in a cell is `.cr-meta`.
- **Sorting:** mark the sorted column with `aria-sort`; it turns `text`.
- You provide the columns, the rows, the filters with counts and the create action. Use `text-align: end`, not `right`, so it mirrors in Arabic. When there are no rows, show Empty inside the Card.
