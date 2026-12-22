/** Short messages about finished actions, at the bottom of the window. */
import { Toaster as Sonner, toast as sonner } from "sonner";
import { alert } from "./AlertDialog";

/** A toast button that shows git's raw output in a dialog, so the toast itself never changes size. */
const detailsButton = (title: string, details?: string) =>
  details ? { label: "Details", onClick: () => void alert({ title, body: "What git said:", details }) } : undefined;

/** Shows action results: `ok` for success, `fail` with a plain next step, `undo` with an Undo button, `note` for a
 * plain fact. `details` is the raw output, behind a Details button. `undo` returns an id for `dismiss`. */
export const toast = {
  ok(summary: string, details?: string) {
    sonner.success(summary, { action: detailsButton(summary, details) });
  },
  fail(summary: string, next: string, details?: string) {
    sonner.error(summary, { duration: 10000, description: next, action: detailsButton(summary, details) });
  },
  undo(summary: string, onUndo: () => void) {
    return sonner(summary, { duration: 6000, action: { label: "Undo", onClick: onUndo } });
  },
  note(summary: string) {
    sonner(summary);
  },
  dismiss(id: string | number) {
    sonner.dismiss(id);
  },
};

/** Where toasts appear. Mount once, passing the shown theme. */
export function Toaster({ theme }: { theme: "dark" | "light" }) {
  return <Sonner theme={theme} position="bottom-center" closeButton toastOptions={{ className: "k-toast" }} />;
}
