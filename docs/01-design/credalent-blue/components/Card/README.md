# Card

Cards group one subject on the page canvas: white `surface`, a `border` hairline, 17px corners and an almost invisible shadow.

You provide a heading (`heading` style) and content. `cr-card__pad` gives the 24px padding; `cr-card__head` is a heading row with one link on the right. A KPI card (`cr-kpi`) holds a label, one `metric` number with its unit, and one line saying what it is measured against.

- At most four KPI cards in a row on desktop, two on tablet, one on mobile.
- Every number carries a unit and a comparison or basis. Never add counts of different things.
- Icon tiles are `brand-subtle` by default. A tile is teal, amber or red only when the card's state is verified, a claim to check, or broken.
- No trend sparkline unless the trend is the point. Lead with decisions and evidence coverage, not volume.
- Cards do not nest. Inside a card, separate with hairline rows.
