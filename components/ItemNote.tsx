"use client";

import { useState, useTransition } from "react";
import { saveItemNote } from "@/app/actions";
import { ITEM_NOTE_MAX, itemNoteLines } from "@/lib/item-note";
import { useStaffT } from "@/components/StaffLang";

/**
 * The office's remarks on a DO, one per line ("+ Add remarks"; it began as typed items for M- DOs,
 * before AutoCount sent invoice items). Those allowed (lib/item-note.ts canEditItemNote) get a box to type or change them.
 */
export function ItemNote({ doId, note, canEdit }: { doId: string; note: string | null; canEdit: boolean }) {
  const [editing, setEditing] = useState(false);
  const [text, setText] = useState(note ?? "");
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const t = useStaffT();
  const lines = itemNoteLines(note);

  if (editing) {
    return (
      <div className="space-y-1.5">
        <textarea
          autoFocus
          rows={Math.min(8, Math.max(3, text.split("\n").length + 1))}
          maxLength={ITEM_NOTE_MAX}
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder={t.itemNote.placeholder}
          className="input text-xs"
          aria-label={t.itemNote.aria}
        />
        {error && <p className="text-xs text-rose-600">{error}</p>}
        <div className="flex gap-1.5">
          <button
            disabled={pending}
            onClick={() =>
              start(async () => {
                setError(null);
                const res = await saveItemNote(doId, text).catch(() => ({ error: t.couldntSave }));
                if (res?.error) setError(res.error);
                else setEditing(false);
              })
            }
            className="btn-primary px-3 py-1 text-xs disabled:opacity-50"
          >
            {pending ? t.saving : t.itemNote.save}
          </button>
          <button
            disabled={pending}
            onClick={() => {
              setText(note ?? "");
              setError(null);
              setEditing(false);
            }}
            className="btn-secondary px-3 py-1 text-xs"
          >
            {t.cancel}
          </button>
        </div>
      </div>
    );
  }

  if (!lines.length && !canEdit) return null;
  return (
    <div className="rounded bg-slate-50 px-1.5 py-1 text-xs">
      {lines.length > 0 && (
        <ul className="space-y-0.5 text-slate-700">
          {lines.map((l, i) => <li key={i}>📝 {l}</li>)}
        </ul>
      )}
      {canEdit && (
        <button
          onClick={() => {
            setText(note ?? "");
            setEditing(true);
          }}
          className={`font-medium text-brand-700 hover:underline ${lines.length ? "mt-1" : ""}`}
        >
          {lines.length ? t.itemNote.edit : t.itemNote.add}
        </button>
      )}
    </div>
  );
}
