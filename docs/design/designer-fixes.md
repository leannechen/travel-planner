# Designer fixes

Changes the design files need. Update the `source/` files and re-export the PNGs, then tick the item.

## Event panel: kind dropdown and Save / Cancel footer (designed 2026-10-20)

The panel saves on the Save button (PRD §3.2), so the earlier autosave look is gone. Developers: build from #46, and see #03, #04, #05, #07, #08, #09 for the panel in place.

- [x] Kind chips replaced by a dropdown tinted with the kind's color, icon and name; the selected row uses the same tint for border and background (#46, #04, #05, #07, #09; phone #03, #08).
- [x] Footer: `⋯` menu on the left, Cancel and Save on the right, Save is the only filled button. No "Saved" indicator, no "Saved automatically" (#46, all panels).
- [x] `⋯` menu by state: scheduled Event (Move to Backlog, Archive, Delete), Backlog Event (Archive, Delete), Archived Event (Restore to Backlog, Delete) (#46).
- [x] New Event: no `⋯`, Save reads "Add Event". Nothing changed yet: Cancel reads "Close". Phone: no Cancel, `⋯` plus a full-width Save (#46, #03, #08).
- [x] Side panel keeps its footer in view: the body is clipped with a fade (it scrolls in the app) and the footer stays at the bottom (#04, #46).
- [x] PRD §3.2 and §4 now describe the `⋯` menu, including Move to Backlog and Restore to Backlog (2026-10-20).

## Opening hours are read-only (decided 2026-10-18)

Opening hours come from Google and the user cannot edit them (PRD §3.2). The field must look read-only (plain text, no dropdown chevron), and the kind-switch note must not mention opening hours.

- [x] `09-panel-switch-kind.dc.html` (#09): remove "opening hours" from the notes ("Duration and opening hours kept, hidden for Lodging" becomes "Duration kept, hidden for Lodging"; same for the Transport example text).
- [x] `04-event-panel-side.dc.html` (#04), `07-event-panel-kinds-desktop.dc.html` (#07), `06-map-view.dc.html` (#06): the Opening hours field is drawn as an input with a chevron; draw it as read-only text with a "from Google" hint.
- [x] `18-viewer-mode.dc.html` (#18), `03`/`04`/`05` `*event-panel*.dc.html`, `08-event-panel-kinds-phone.dc.html`: check the same.
- [x] `30-ds-components.dc.html` (#30): no change expected (the warning style stays).

## Opening hours on request (PRD §3.5, plan step 16; designed 2026-10-19)

Opening hours are fetched only when the user presses a button. Everything the plan listed as "not designed yet" is now drawn in `44-opening-hours.dc.html` (#44). Developers: build from #44, and see #04, #05, #07 (desktop) and #03, #08 (phone) for the section in place.

- [x] Section after Contact, before Image: button "Get opening hours from Google" (off), loading, one line when the same every day, the Event's weekday with a "Whole week" toggle, "from Google" beside the hours, "Remove opening hours" action (#44 states 1 to 5, 11, 12).
- [x] Notes: no start date (week shown plus a note that dates are needed), Google has no hours (#44 states 6, 7).
- [x] Read-only panels (Map View #06, Viewer #18): hours and conflict text, no button, no Remove action (#44 state 8).
- [x] Section not shown for Lodging, Transport, or an Event without a place (#44 state 10).
- [x] One general conflict text "Opening hours may conflict": amber label and amber border on the card (all boards that showed "Closes at 18:00"), the same text beside the hours in the panel, dark theme included (#44 state 9 and cards). No detail, no dismissal.
- [x] Proposed Traditional Chinese wording is on #44. Not drawn: hours that fail to fetch (the spec shows no hours and no label).

## Phone: account and Trip menus (designed 2026-10-20)

Language, theme, log out, Share and Export were spread over several phone screens. #47 puts them in two places. Developers: build from #47; desktop is unchanged.

- [x] Account button (round avatar; person icon for guest and Viewer) opens a bottom sheet: Language, Theme, Log out. Guest: "Log in to save your progress", Language, Theme.
- [x] Trip `⋯` button opens a bottom sheet: Share…, Export…, Trip settings…. Share is no longer in the top bar, so the Trip title keeps about 230px.
- [x] By role: Owner has all three; Editor has Export and Trip settings (no Share); Viewer has no `⋯` and no Notes, with a "Read only" chip; guest sees Share and Export marked "Needs login".
- [x] No "My Trips" row on phone: tapping the Trip title opens the Trip list. Desktop keeps My Trips in the account menu.
- [x] A logged-in Viewer's Trip title keeps the ▾ (Trip list and Shared with me); a Viewer who is not logged in has none (#47 top bar strips).
- [x] PRD §8 and §14 updated.

## Email and password login only (decided 2026-10-20)

Google login moves to the next phase: Auth0 keeps a Google login and an email login with the same address as two accounts, and merging them is not in the first release.

- [x] `36-login-hosted.dc.html` (#36): removed the "or" divider and "Continue with Google" from every frame; design notes updated.
- [x] PRD §8, ADR 0006, design-spec and the implementation plan (next phase) updated.

## Auth0 review of the login flows (2026-10-20)

Checked against the Auth0 documentation (Universal Login, page templates, internationalization, email verification, refresh tokens, logout).

- [x] #36: no tabs (Auth0 renders two linked screens; tabs would need ACUL); "Don’t have an account? Sign up" / "Already have an account? Log in" links; terms line moved outside the card (page template footer); dark row replaced by a Traditional Chinese row (`ui_locales=zh-TW`), since Auth0 documents no dark mode.
- [x] #41: the page names the invited email; Log in / Sign up prefill it (`login_hint`, `screen_hint=signup`).
- [x] #48 (new): invitation with another account, email not verified (resend), joined toast; session expired with an open Event panel ("Log in to save", popup login); account spot placeholder while loading.
- [x] #37 C: shown only when Auth0 returns an error; going back from the hosted page shows nothing.
- [x] #40: notes point to the popup login and #48.
- [x] PRD §8 and plan steps 18 and 20 updated.
- [ ] #38, #01, #02, #47 do not draw the loading placeholder; #48 covers it for all top bars.

## Production issues (designed 2026-11-30)

Reported in production. A ticked item is designed; all ticked items below were built on 2026-11-30. Where the app differs from the boards, a **Built** line says so.

### 02 Backlog add button

- [x] The "+" leaves the Backlog header, which now holds only the title, count and collapse. A full-width dashed "Add to Backlog" button (`.add-row`) is the first thing in the Backlog body (above the cards, so it does not move as the list grows). Reason: no more mis-hits next to collapse, and the button says what it does (#01, #04, #05, #12, #13, #22, #32, #34, #35, #37, #38, #40; component on #30).

### 03 Blank Trip: number of days

- [x] Blank Trip has a "Number of days" stepper (`.stp`) between Start date and Default travel mode: default 3 (changed from 1 on 2026-11-30), range 1 to 100 (the per-Trip Day limit), typing allowed. Reason: one control that works with or without a start date (#24 desktop, #24b phone). Zh: 天數.

### 04 One add control per Day header

- [x] A desktop Day header is: drag handle, Day number, date, `⋯` menu. The per-Day "+" (add Event), the trash button and every "+" insert circle between Days are gone (#01, #11 already drew the header; now stated as the only one).
- [x] Day menu: **Add Event** (new, first), Move earlier, Move later, Insert Day before, Insert Day after, Delete Day (#11 desktop, #14 phone sheet). Reason: a Day can still be inserted at any position (PRD §3.1), and keyboard, touch and screen-reader users keep a labelled way to add an Event. Zh: 新增事件、往前移、往後移、在前面插入一天、在後面插入一天、刪除這天.
- [x] One **Add Day** control after the last Day (#11). Phone keeps the "+" at the end of the Day tabs. Zh: 新增一天. Its first design (a dashed button in a 132px column, built) was replaced on 2026-11-30, see below.

### 05 Day width and the drag handle

- [x] Minimum Day width `--day-min` 260px; header text never wraps. Above the minimum the Days share the width; below it the grid scrolls sideways. At 1440px this starts at 4 Days with both side panels open and at 5 with both collapsed (#11 shows the narrowest header; the other boards keep 280px Days). Reason: 260px fits handle, "第 10 天", date with weekday and menu in both languages, and keeps Event titles readable.
- [x] No "<" ">" buttons on desktop: Days move by the drag handle (#11, #12, drawn since the first design and not built), by the Day menu, or with Alt+←/→ while the handle has focus. Phone has no handle.

### 07 Backlog pins on the map

- [x] A Backlog pin is a solid dark gray (`--map-backlog` #374151) rounded square with a white bookmark icon, white halo and a dark outer ring (`--sh-pin`); the list heading, list rows and legend use the same mark (#06, #30). Day pins get the same outer ring. Reason: the empty dashed circle disappeared into the base map; shape and icon, not only color, tell Backlog from a Day, on any base map. Still "gray" as PRD §6 says.
- [ ] Optional, outside the code: a cloud map style on the Map ID (Google Cloud console > Google Maps Platform > Map styles) that hides business and other POI icons and labels (keep parks and stations) and lowers road and land saturation.
- [x] Built: the app keeps its Day colors and puts dark numbers on the pale pins (light theme: Days 2, 3, 4, 5 and 7; dark theme: all). The design's Day colors (`hf.css`) are darker. Light `--d1` was changed to #5865da: its white number has a contrast of 4.9 (it was 4.0), and it stays as far from the purple of Day 6.

### 08 Name labels on the map

- [x] Every pin shows its Event title by default (`.mlabel`): one line, cut at 168px, right of the pin, flipped left when the right side is taken, hidden when both are (hover, focus or selection shows it). The selected pin's label is dark, wraps to 240px and adds "Day N · time" (or "Backlog"). A Transport departure pin has no label until hovered or selected (#06, #30). Reason: names without hovering, while pins never move or disappear for the sake of a label.

### 10 Change the Day in the Event panel

- [x] Every Event panel has a Day field, on desktop too (Schedule and Map View): `Day | Start | Duration` in one row (Transport: Day, Departure, Arrival; Lodging: Check-in Day). Options read "Day N · date", then Backlog (not scheduled) and Archive. It waits for Save, keeps the start time and moves nothing else (#06 redrawn with the current panel and the list open; #04, #05, #07 already drew the field). Reason: in the Map View the user groups Events into Days by where they are, and cannot drag there.
- [x] #06 panel now has the current kind dropdown and footer (it still showed the 2026-10-18 panel).
- **Built:** options use the app's date format ("Day 1 · 12/01 Tue"). A scheduled Transport puts Day on its own line, with Departure and Arrival below, because the arrival time did not fit in a third of the row.

### 11 Pinned time axis

- [x] The hour labels stay at the left edge while the Days scroll sideways: an opaque 52px column above Event cards and Day headers, with a right border (and a soft shadow once scrolled). The corner above it is opaque too (#49, new). Reason: without the hours a Day far to the right cannot be read.

### 12 No placeholder tile on Event blocks

- [x] A tall Event block without a picture has no icon tile: it is laid out like any other block (top-aligned, full width) (#26, #30). Not made optional. Reason: the kind icon before the title already says the kind, and a setting would be one more thing to decide for no new information. The Event panel's image area keeps its icon tile.

### 13 Opening the side panel moves nothing

- **Built:** instead of adding scroll room after the last column, the Days grid ends at the panel's left edge while the panel is open and its columns keep their width. It looks the same, and drag auto-scroll works at the visible edge.
- [x] The side panel lies over the right edge, below the top bar, 416px wide (`.panel-over`). Backlog, Day columns, Todos and top bar keep their size and place (#04, compare #01). Reason: a layout that reflows on every click makes the user lose the card they clicked.
- [x] Covered Days stay reachable: the Days grid gets extra scroll room equal to the part the panel covers (416px minus the Todos column: 144px, or 360px with Todos collapsed, 416px for a Viewer), and the selected card scrolls sideways into the uncovered part, with 16px to spare. Closing the panel does not scroll back. Todos are covered while the panel is open.
- [x] Expanded (dialog) and phone sheet are unchanged and add no scroll room. The Map View already floats the panel.

### Add Day restyle (feedback on the built 04, 2026-11-30)

- [x] Design: the dashed horizontal button and its 132px column become a 48px end rail (`--add-day-w`) with one 30px icon button (`.ib`, calendar-plus) in the header row; a tooltip below it carries "Add Day" / 新增一天, or the limit reason at 100 Days. Reason: it reads as a tool that closes the header row, not as a button standing among the columns, and 3 Days now fit at 1440px with both side panels open (#11, #49).
- [x] Built in `apps/web`.

## Earlier list

- [ ] Language, theme, Share and Export placement at the bottom of the left sidebar (the full earlier list was only in chat; add the other items here).
