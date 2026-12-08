// The InterviewsCal artboard's icons, and one for each state of an interview (AIV-P1-311).
import type { ReactNode } from 'react';
import type { CalendarLook } from '../domain/calendar.ts';

const glyph = (children: ReactNode) =>
  function Icon({ className = 'size-4' }: { className?: string }) {
    return (
      <svg
        aria-hidden="true"
        viewBox="0 0 24 24"
        className={`shrink-0 ${className}`}
        fill="none"
        stroke="currentColor"
        strokeWidth="2.2"
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        {children}
      </svg>
    );
  };

export const PlusIcon = glyph(<path d="M12 5v14M5 12h14" />);
export const ArrowIcon = glyph(<path d="M19 12H5M11 6l-6 6 6 6" />);
export const ClockIcon = glyph(
  <>
    <circle cx="12" cy="12" r="8.5" />
    <path d="M12 7.5V12l3 2" />
  </>,
);
export const PeopleIcon = glyph(
  <path d="M5.8 8a3.2 3.2 0 1 0 6.4 0 3.2 3.2 0 1 0-6.4 0M3 20c0-3.3 2.7-5.5 6-5.5s6 2.2 6 5.5M16 5.2a3 3 0 0 1 0 5.6M17.5 14.8c2.1.6 3.5 2.4 3.5 5.2" />,
);
export const SearchIcon = glyph(
  <>
    <circle cx="11" cy="11" r="7" />
    <path d="m20 20-3.5-3.5" />
  </>,
);
export const LinkIcon = glyph(
  <path d="M10 14a4.5 4.5 0 0 0 6.4 0l3-3A4.5 4.5 0 0 0 13 4.6L11.8 5.8M14 10a4.5 4.5 0 0 0-6.4 0l-3 3A4.5 4.5 0 0 0 11 19.4l1.2-1.2" />,
);
export const EnvelopeIcon = glyph(
  <path d="M5 5h14a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2zM3 7l9 6 9-6" />,
);
const CalendarIcon = glyph(<path d="M4 6h16v14H4zM4 10.5h16M8.5 3.5V7M15.5 3.5V7" />);
export const PenIcon = glyph(<path d="M4 20l1-4.5L16.5 4 20 7.5 8.500 19zM14 6.500 17.500 10" />);
const MicrophoneIcon = glyph(
  <path d="M12 3a3 3 0 0 0-3 3v5a3 3 0 0 0 6 0V6a3 3 0 0 0-3-3zM5 11a7 7 0 0 0 14 0M12 18v3" />,
);
const TickIcon = glyph(<path d="m5 12.500 4.500 4.500L19 7.500" />);
const CrossIcon = glyph(<path d="M6 6l12 12M18 6 6 18" />);

/** Colour never alone (DESIGN.md): every state has its own icon beside its word. */
export const LOOK_ICONS: Record<CalendarLook, typeof ClockIcon> = {
  next: ClockIcon,
  today: ClockIcon,
  upcoming: CalendarIcon,
  in_progress: MicrophoneIcon,
  scorecard_due: PenIcon,
  completed: TickIcon,
  cancelled: CrossIcon,
  withdrawn: CrossIcon,
};
