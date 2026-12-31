import type { ReactNode } from 'react';
import type { BillingSection, OpsSection } from '../domain/ops.ts';

// The inside of AppShell's 24 px, 1.75 stroke icons, paths copied from A-Notify.dc.html; Approvals is not on the artboard.
export const opsNavIcons: Record<OpsSection | BillingSection | 'home', ReactNode> = {
  home: (
    <>
      <rect x="3" y="3" width="7" height="9" rx="1.5" />
      <rect x="14" y="3" width="7" height="5" rx="1.5" />
      <rect x="14" y="12" width="7" height="9" rx="1.5" />
      <rect x="3" y="16" width="7" height="5" rx="1.5" />
    </>
  ),
  business: <path d="M4 20V10M10 20V4M16 20v-7M21 20H3" />,
  workspaces: (
    <>
      <path d="M6 22V4a2 2 0 0 1 2-2h8a2 2 0 0 1 2 2v18ZM6 12H4a2 2 0 0 0-2 2v6a2 2 0 0 0 2 2h2" />
      <path d="M18 9h2a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2h-2M10 6h4M10 10h4M10 14h4M10 18h4" />
    </>
  ),
  support: (
    <>
      <circle cx="12" cy="12" r="9" />
      <circle cx="12" cy="12" r="4" />
      <path d="m5.6 5.6 3.6 3.6M14.8 14.8l3.6 3.6M18.4 5.6l-3.6 3.6M9.2 14.8l-3.6 3.6" />
    </>
  ),
  // Role requests (AIV-P5-016): lucide "inbox".
  requests: (
    <path d="M22 12h-6l-2 3h-4l-2-3H2M5.45 5.11 2 12v6a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2v-6l-3.45-6.89A2 2 0 0 0 16.76 4H7.24a2 2 0 0 0-1.79 1.11z" />
  ),
  notifications: <path d="M3 10v4h4l9 5V5L7 10zM19.5 9a4 4 0 0 1 0 6" />,
  approvals: (
    <>
      <path d="M8 4h8M8 4a2 2 0 0 0-2 2v13a1 1 0 0 0 1 1h10a1 1 0 0 0 1-1V6a2 2 0 0 0-2-2" />
      <path d="m9 13 2.2 2.2L15.5 11" />
    </>
  ),
  moderation: <path d="M4 15s1-1 4-1 5 2 8 2 4-1 4-1V3s-1 1-4 1-5-2-8-2-4 1-4 1zM4 22v-7" />,
  privacy: <path d="M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6zM9 12l2 2 4-4" />,
  events: <path d="M21 12a9 9 0 1 1-3-6.7M21 3v5h-5M12 8v5M12 16v.5" />,
  'master-data': <path d="M12 5v15M12 5c-3-2-6-2-9-1v15c3-1 6-1 9 1 3-2 6-2 9-1V4c-3-1-6-1-9 1z" />,
  audit: <path d="M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8M3 3v5h5M12 7v5l4 2" />,
  // AIV-P2-253: a spark over a baseline, for what the AI did and what it cost.
  ai: <path d="M12 3l1.8 4.7L18.5 9.5l-4.7 1.8L12 16l-1.8-4.7L5.5 9.5l4.7-1.8zM4 20h16" />,
  quality: (
    <>
      <rect x="2.5" y="8.5" width="19" height="7" rx="3.5" />
      <path d="M6 12h6" strokeWidth="3" />
      <path d="m14.5 14 1.2-4M17.5 14l1.2-4" strokeWidth="1.5" />
    </>
  ),
  // System health: a pulse line, as AHealth.dc.html draws it.
  health: <path d="M3 12h4l3-8 4 16 3-8h4" />,
  // Team: two people (lucide "users"); A-Team.dc.html draws the same shape.
  team: (
    <>
      <path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2M16 3.13a4 4 0 0 1 0 7.75M22 21v-2a4 4 0 0 0-3-3.87" />
      <circle cx="9" cy="7" r="4" />
    </>
  ),
  // Billing: a card; Invoices: a page with lines (lucide "credit-card", "file-text").
  billing: (
    <>
      <rect x="2" y="5" width="20" height="14" rx="2" />
      <path d="M2 10h20" />
    </>
  ),
  invoices: (
    <>
      <path d="M15 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7z" />
      <path d="M14 2v4a2 2 0 0 0 2 2h4M8 13h8M8 17h5" />
    </>
  ),
  // Money in and out: two opposite arrows (lucide "arrow-left-right").
  transactions: <path d="M8 3 4 7l4 4M4 7h16M16 21l4-4-4-4M20 17H4" />,
  plans: (
    <>
      <path d="m12 2 9 5v10l-9 5-9-5V7z" />
      <path d="m3 7 9 5 9-5M12 12v10" />
    </>
  ),
};
