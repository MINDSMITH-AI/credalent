PageContainer and PageLayout: the one frame for every page.

Every recruiter page is one stack: PageHeader, then the AgentBar (optional), then a Toolbar (optional), then content, with **one 24px gap** between them. Nothing else sets a margin between these blocks. A missing block leaves no gap.

- Frame (`cr-page cr-page--sys`): 32px top, 36px sides, 48px bottom, max width 1360px, centred; 16px sides under 768px.
- Inside content: cards are 20px apart, card padding 24px.
- In code: `PageContainer` owns width, gutters and the gap on every surface (recruiter, candidate, client, operator); `PageLayout` puts the header, AgentBar and toolbar into it. No page sets its own width, padding or gap.
