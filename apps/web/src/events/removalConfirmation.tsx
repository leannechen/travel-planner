import { needsTodoConfirmation, summarizeTodoDeletion, type Event, type TodoDeletionSummary, type Trip } from "@travel-planner/shared";
import { useState } from "react";
import { useT } from "../i18n/preferences";
import { ConfirmDialog } from "../ui/ConfirmDialog";

// "Do not remind me again" for the Todo-deletion dialogs. Kept in this browser until accounts exist
// (step 18); there is no setting to turn it back on in v1 (PRD §5).
const SKIP_REMINDER_KEY = "travel-planner.skip-todo-reminder";

function readSkipReminder() {
  try {
    return localStorage.getItem(SKIP_REMINDER_KEY) === "1";
  } catch {
    return false;
  }
}

function saveSkipReminder() {
  try {
    localStorage.setItem(SKIP_REMINDER_KEY, "1");
  } catch {
    // Without storage the dialog simply comes back next time.
  }
}

// An Event about to be archived or deleted, waiting for the user's answer.
export type Removal = {
  action: "archive" | "delete";
  title: string;
  summary: TodoDeletionSummary;
  resolve: (confirmed: boolean) => void;
};

// Asks before archiving or deleting an Event that has Todos, which go with it (PRD §5). `meId` is
// the user, once known; until then no Todo can be called someone else's.
export function useRemovalConfirmation(meId: string | undefined) {
  const [removal, setRemoval] = useState<Removal | undefined>();

  // Answers true at once when there is nothing to ask. The answer "do not remind me again" is remembered.
  function confirmRemoval(trip: Trip, event: Event, action: Removal["action"]): Promise<boolean> {
    const counted = summarizeTodoDeletion(trip.todos, event.id, meId ?? "");
    const summary = meId ? counted : { ...counted, byOthers: 0 };
    if (!needsTodoConfirmation(summary, readSkipReminder())) return Promise.resolve(true);
    return new Promise((resolve) => setRemoval({ action, title: event.title, summary, resolve }));
  }

  function answerRemoval(confirmed: boolean, skipReminder = false) {
    if (!removal) return;
    if (confirmed && skipReminder) saveSkipReminder();
    removal.resolve(confirmed);
    setRemoval(undefined);
  }

  return { removal, confirmRemoval, answerRemoval };
}

// The question itself: how many Todos go with the Event, and whose.
export function RemovalDialog({ removal, onAnswer }: { removal: Removal; onAnswer: (confirmed: boolean, skipReminder?: boolean) => void }) {
  const t = useT();
  return (
    <ConfirmDialog
      title={t(removal.action === "archive" ? "removal.archiveTitle" : "removal.deleteTitle", { title: removal.title })}
      confirmLabel={t(removal.action === "archive" ? "removal.archiveConfirm" : "removal.deleteConfirm")}
      tone={removal.action === "archive" ? "primary" : "danger"}
      reminderOption
      onConfirm={(skip) => onAnswer(true, skip)}
      onCancel={() => onAnswer(false)}
    >
      <p>
        <strong>{t("count.todo", { count: removal.summary.count })}</strong>
        {removal.summary.byOthers > 0
          ? t("removal.restOthers", { others: removal.summary.byOthers })
          : t("removal.rest")}
      </p>
      <ul>
        {removal.action === "archive" ? (
          <>
            <li>{t("removal.archiveNote1")}</li>
            <li>{t("removal.archiveNote2")}</li>
          </>
        ) : (
          <li>{t("removal.deleteNote")}</li>
        )}
      </ul>
    </ConfirmDialog>
  );
}
