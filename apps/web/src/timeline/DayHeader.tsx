import { useDraggable } from "@dnd-kit/react";
import { GripVertical } from "lucide-react";
import { useId, type KeyboardEvent, type ReactNode } from "react";
import { useT } from "../i18n/preferences";
import { keyOf } from "../ui/shortcuts";

// A Day's drag is told apart from an Event's by its id.
const DAY_DRAG = "day:";
export const dayDragId = (dayId: string) => `${DAY_DRAG}${dayId}`;
export const draggedDayId = (id: string) => (id.startsWith(DAY_DRAG) ? id.slice(DAY_DRAG.length) : undefined);

type Props = {
  dayId: string;
  position: number;
  column: number;
  // Whether the Day can be moved here: not on a phone and not for a Viewer.
  movable: boolean;
  readOnly: boolean;
  // A Day change is on its way to the server, so no other can start.
  busy: boolean;
  onMoveBy: (by: -1 | 1) => void;
  // The title and the Day menu.
  children: ReactNode;
};

// The header of a Day column. Its handle drags the header, which stands for the Day (design 11, 12);
// with the handle focused, Alt and an arrow key move the Day.
export function DayHeader({ dayId, position, column, movable, readOnly, busy, onMoveBy, children }: Props) {
  const t = useT();
  const { ref, handleRef, isDragging } = useDraggable({ id: dayDragId(dayId), disabled: !movable || readOnly || busy });
  const hintId = useId();

  function onKeyDown(e: KeyboardEvent) {
    if (!e.altKey || (e.key !== "ArrowLeft" && e.key !== "ArrowRight")) return;
    // Alt+Left is the browser's Back on Windows.
    e.preventDefault();
    onMoveBy(e.key === "ArrowLeft" ? -1 : 1);
  }

  return (
    <section
      // Without a handle the library would make the whole header a focusable button.
      ref={movable ? ref : undefined}
      className={isDragging ? "day-head dragging" : "day-head"}
      aria-label={t("day.title", { n: position })}
      // The N shortcut adds to the Day whose header has the focus.
      data-day-id={dayId}
      style={{ gridColumn: column, gridRow: 1 }}
    >
      {movable && (
        <>
          <button
            ref={handleRef}
            type="button"
            className="day-handle"
            disabled={readOnly}
            aria-label={t("day.moveHandle", { n: position })}
            title={t("day.dragHint")}
            // Its own description: the drag library gives its text, which is about Events, only to
            // what has none.
            aria-describedby={hintId}
            onKeyDown={onKeyDown}
          >
            <GripVertical size={16} aria-hidden="true" />
          </button>
          <span id={hintId} className="day-handle-hint" aria-hidden="true">
            {t("day.moveHint", { keys: keyOf("move-day") ?? "" })}
          </span>
        </>
      )}
      {children}
    </section>
  );
}
