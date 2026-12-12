# Calendar

The interviews calendar is FullCalendar (v6), themed by wrapping it in `.cr-fc`. Do not build an interactive calendar by hand.

You provide the events (title, start, end, a meta line and a status) and the workspace's working days and hours. Configure it this way:

| Option                          | Value                                                                                                                                                                                   |
| ------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `initialView`                   | `timeGridWeek`; Day, Month and List are the other views                                                                                                                                 |
| `headerToolbar`                 | `false`. Use the app's own head: a title and a SegmentedControl that calls `changeView`                                                                                                 |
| `slotMinTime` / `slotMaxTime`   | 08:00 to 18:00, a workspace setting                                                                                                                                                     |
| `hiddenDays` / `firstDay`       | Monday to Friday for UAE workspaces                                                                                                                                                     |
| `allDaySlot`, `expandRows`      | `false` and `true`, so the week fits with no scroll box inside the page                                                                                                                 |
| `nowIndicator`, `businessHours` | The now line in `err-text`; lunch shown as a non-working block                                                                                                                          |
| `eventContent`                  | Custom: a bold name, then time and round ("Round 2 · in 20 min")                                                                                                                        |
| `eventClassNames`               | By status: `is-next` (the next interview, `brand` outline), `is-due` (scorecard due, warn), `is-booked` (just booked, ok), `fc-suggest` (a slot the assistant suggests: dashed, violet) |
| `eventClick`                    | Opens the selected interview in a side panel, not a popup                                                                                                                               |
| External queue                  | The "To schedule" list is draggable with `@fullcalendar/interaction`; `eventReceive` books it                                                                                           |

- `.cr-fc` sets FullCalendar's own variables (`--fc-border-color`, `--fc-today-bg-color`, `--fc-now-indicator-color` and the event colours) to Credalent tokens, so it follows light and dark.
- Clicking a suggested slot books it, after the usual preview and confirm.
- `.cr-cal` in the stylesheet is only the static five-day strip for a summary card or an email, where a script cannot run.
