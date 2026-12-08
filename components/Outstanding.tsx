"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import Link from "next/link";
import { createPortal } from "react-dom";
import { addOutstanding, clearOutstanding, getDoHistory, getDoItems, getPodPhotoUrls } from "@/app/actions";
import { fmtDate, fmtDateTime, fmtQty } from "@/lib/format";
import type { PodPhoto } from "@/lib/pod";
import { HandOver, type HandOverInfo } from "@/components/HandOver";
import { OfficeCancel } from "@/components/OfficeCancel";
import { useStaffT } from "@/components/StaffLang";
import { EVENT_LABEL, type DoItem, type Outstanding, type OutstandingTodo, type StatusEvent, type DoStatus } from "@/lib/types";

/** Green "Clear" button: marks an outstanding item as done. */
export function ClearButton({ id }: { id: string }) {
  const [pending, start] = useTransition();
  const [error, setError] = useState(false);
  const t = useStaffT();
  return (
    <button
      type="button"
      disabled={pending}
      onClick={() =>
        start(async () => {
          try {
            await clearOutstanding(id);
          } catch {
            setError(true);
          }
        })
      }
      title={error ? t.popup.couldntClear : undefined}
      className="rounded-lg bg-emerald-600 px-3 py-1 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-50"
    >
      {pending ? t.popup.clearing : error ? t.popup.retry : t.clear}
    </button>
  );
}

/**
 * A DO number that opens the DO's items, with "Add remark" for flagging outstanding work.
 * `history`: also list who changed the DO and when (admins only).
 * `photo`: the DO has a proof-of-delivery photo to show.
 * `docDate`: the AutoCount Doc Date, shown under the customer.
 * `createdAt`: when the DO came into the system; shown instead when there's no Doc Date (special DOs).
 * `handOver`: the user can assign the DO to another branch to deliver (its own branch only).
 * `officeCancel`: the user can mark the DO cancelled (AutoCount cancelled it, the sync missed it) or undo that;
 *   `reason` is set once it's marked.
 */
export function DoOutstanding({
  doId,
  doNo,
  customer,
  open,
  history = false,
  photo = false,
  createdAt,
  docDate,
  handOver,
  officeCancel,
  print,
}: {
  doId: string;
  doNo: string;
  customer?: string;
  open: Outstanding[];
  history?: boolean;
  photo?: boolean;
  createdAt?: string;
  docDate?: string | null;
  handOver?: HandOverInfo;
  officeCancel?: { reason: string | null; attempts?: number; canEditPoints?: boolean };
  /** Special orders the user may print (lib/special.ts canPrintSpecial): a Print button in the popup. */
  print?: { printed: number };
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [isOpen, setOpen] = useState(false);
  const [items, setItems] = useState<DoItem[] | null>(null);
  const [events, setEvents] = useState<StatusEvent[] | null>(null);
  const [photoUrls, setPhotoUrls] = useState<PodPhoto[]>([]);
  const [state, setState] = useState<"idle" | "loading" | "error">("idle");
  const [adding, setAdding] = useState(false);
  const t = useStaffT();
  const P = t.popup;

  async function show() {
    setOpen(true);
    setState("loading");
    try {
      // Items don't change; history and the photo link (it expires) are fetched fresh on every open.
      const [i, h, p] = await Promise.all([items ?? getDoItems(doId), history ? getDoHistory(doId) : null, photo ? getPodPhotoUrls(doId) : []]);
      setItems(i);
      setEvents(h);
      setPhotoUrls(p);
      setState("idle");
    } catch {
      setState("error");
    }
  }

  useEffect(() => {
    if (isOpen) dialog.current?.showModal();
  }, [isOpen]);

  return (
    <>
      <button type="button" onClick={show} className="hover:text-brand-700 hover:underline" title={photo ? P.titlePhoto : P.title}>
        {doNo}
        {photo && <span className="ml-1" aria-label={P.hasPhoto}>📷</span>}
      </button>
      {/* Portalled to <body> so the popup isn't nested inside the card's markup. */}
      {isOpen &&
        createPortal(
          <dialog
            ref={dialog}
            onClose={() => setOpen(false)}
            // Clicking the dark backdrop closes it.
            onClick={(e) => e.target === dialog.current && dialog.current?.close()}
            className="m-auto w-[min(32rem,calc(100vw-2rem))] rounded-2xl p-0 text-left text-sm text-slate-800 shadow-xl backdrop:bg-slate-900/40"
          >
            <div className="flex items-start justify-between gap-3 border-b border-slate-100 px-5 py-4">
              <div>
                <h2 className="text-lg font-semibold tracking-tight">{doNo}</h2>
                {customer && <p className="text-slate-600">{customer}</p>}
                {docDate ? (
                  <p className="text-xs text-slate-400">{P.docDate(fmtDate(docDate, t.locale))}</p>
                ) : (
                  createdAt && <p className="text-xs text-slate-400">{P.created(fmtDate(createdAt, t.locale))}</p>
                )}
              </div>
              <div className="flex shrink-0 items-center gap-3">
                {print && (
                  <Link href={`/deliveries/special/${doId}/print`} className="btn-primary px-3 py-1.5 text-sm" title={print.printed ? P.reprintTitle : P.printTitle}>
                    {print.printed ? P.reprint : P.print}
                  </Link>
                )}
                <button type="button" onClick={() => dialog.current?.close()} aria-label={t.close} className="text-xl leading-none text-slate-400 hover:text-slate-900">
                  ×
                </button>
              </div>
            </div>

            <div className="max-h-[65dvh] space-y-4 overflow-y-auto px-5 py-4">
              {open.length > 0 && <OpenList open={open} />}
              {photo && (
                <div>
                  <div className="mb-1 flex flex-wrap items-baseline justify-between gap-2">
                    <h3 className="font-semibold">{P.pod}{photoUrls.length > 1 && P.photos(photoUrls.length)}</h3>
                    {photoUrls.length > 1 && (
                      <a href={`/api/pod/${doId}/collage`} target="_blank" rel="noreferrer" title={P.viewAllTitle} className="text-sm text-brand-700 hover:underline">
                        🖼 {P.viewAll}
                      </a>
                    )}
                  </div>
                  {photoUrls.length ? (
                    <div className="space-y-2">
                      {photoUrls.map(({ url, gallery }, i) => (
                        <a key={url} href={url} target="_blank" rel="noreferrer" title={P.openFull} className="relative block">
                          {/* eslint-disable-next-line @next/next/no-img-element -- signed Supabase link, not a static asset */}
                          <img src={url} alt={P.photoAlt(i + 1, doNo)} loading="lazy" className="max-h-80 w-full rounded-xl border border-slate-100 object-contain" />
                          {gallery && <span title={P.fromGalleryTitle} className="absolute left-2 top-2 rounded bg-black/65 px-1.5 py-0.5 text-xs text-white">🖼️ {P.fromGallery}</span>}
                        </a>
                      ))}
                    </div>
                  ) : (
                    state === "loading" ? <p className="text-slate-500">{P.loadingPhoto}</p> : state === "idle" && <p className="text-slate-500">{P.photoNotFound}</p>
                  )}
                </div>
              )}
              <div>
                <h3 className="mb-1 font-semibold">{P.items}</h3>
                {state === "loading" && !items && <p className="text-slate-500">{P.loading}</p>}
                {state === "error" && <p className="text-rose-600">{P.loadError}</p>}
                {items && items.length === 0 && <p className="text-slate-500">{P.noItems}</p>}
                {items && items.length > 0 && (
                  <ul className="divide-y divide-slate-100 rounded-xl border border-slate-100">
                    {items.map((l) => (
                      <li key={l.id} className="flex items-start justify-between gap-3 px-3 py-2">
                        <div className="min-w-0">
                          <div className="font-medium">{l.item_code}</div>
                          {l.description && <div className="text-xs text-slate-500">{l.description}</div>}
                        </div>
                        <span className="whitespace-nowrap tabular-nums">
                          {fmtQty(l.qty)} {l.uom}
                        </span>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
              {history && events && <History events={events} />}
              {officeCancel && <OfficeCancel doId={doId} doNo={doNo} {...officeCancel} />}
            </div>

            <div className="flex items-end justify-between gap-3 border-t border-slate-100 px-5 py-3">
              {handOver ? <HandOver doId={doId} {...handOver} /> : <span />}
              <button type="button" onClick={() => setAdding(true)} className="btn-primary shrink-0">
                {P.addRemark}
              </button>
            </div>
          </dialog>,
          document.body,
        )}
      {/* Closing the remark popup (×, Cancel or Save) closes the DO popup behind it too. */}
      {adding &&
        createPortal(
          <AddRemark
            doId={doId}
            doNo={doNo}
            onClose={() => {
              setAdding(false);
              dialog.current?.close();
            }}
          />,
          document.body,
        )}
    </>
  );
}

/** Who changed the DO and when, newest first. */
function History({ events }: { events: StatusEvent[] }) {
  const t = useStaffT();
  return (
    <div>
      <h3 className="mb-1 font-semibold">
        {t.popup.history} <span className="text-xs font-normal text-slate-400">{t.popup.adminOnly}</span>
      </h3>
      {events.length === 0 ? (
        <p className="text-slate-500">{t.popup.noHistory}</p>
      ) : (
        <ol className="space-y-2.5 border-l border-slate-200 pl-3">
          {events.map((e) => (
            <li key={e.id}>
              <p className="font-medium">{t.popup.event[e.status] ?? t.status[e.status as DoStatus] ?? EVENT_LABEL[e.status] ?? e.status}</p>
              {e.note && <p className="text-slate-600">{e.note}</p>}
              <p className="text-xs text-slate-400">
                {fmtDateTime(e.created_at)}
                {e.actor?.full_name && ` · ${e.actor.full_name}`}
              </p>
            </li>
          ))}
        </ol>
      )}
    </div>
  );
}

/** What's still outstanding on a DO, each with its Clear button. */
function OpenList({ open }: { open: Outstanding[] }) {
  const t = useStaffT();
  return (
    <ul className="space-y-2">
      {open.map((o) => (
        <li key={o.id} className="flex items-start justify-between gap-3 rounded-xl border border-rose-200 bg-rose-50 p-3">
          <div className="min-w-0">
            <p className="font-medium text-rose-800">{o.todo === "other" && o.todo_other ? o.todo_other : t.todo[o.todo]}</p>
            <p className="text-slate-700">{o.reason}</p>
            {o.description && <p className="text-xs text-slate-500">{o.description}</p>}
            <p className="mt-1 text-xs text-slate-400">
              {fmtDateTime(o.created_at)}
              {o.creator?.full_name && ` · ${o.creator.full_name}`}
            </p>
          </div>
          <ClearButton id={o.id} />
        </li>
      ))}
    </ul>
  );
}

/** Second popup over the DO popup: "Add remark / outstanding". */
function AddRemark({ doId, doNo, onClose }: { doId: string; doNo: string; onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [todo, setTodo] = useState<OutstandingTodo | "">("");
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const t = useStaffT();
  const P = t.popup;

  useEffect(() => {
    dialog.current?.showModal();
  }, []);

  function save(formData: FormData) {
    setError(null);
    start(async () => {
      try {
        const res = await addOutstanding(formData);
        if (res.error) return setError(res.error);
        dialog.current?.close();
      } catch {
        setError(t.couldntSave);
      }
    });
  }

  return (
    <dialog
      ref={dialog}
      onClose={onClose}
      // Clicking the dark backdrop closes it.
      onClick={(e) => e.target === dialog.current && dialog.current?.close()}
      className="m-auto w-[min(30rem,calc(100vw-2rem))] rounded-2xl p-0 text-left text-sm text-slate-800 shadow-xl backdrop:bg-slate-900/40"
    >
      <div className="flex items-start justify-between gap-3 border-b border-slate-100 px-5 py-4">
        <div>
          <h2 className="text-lg font-semibold tracking-tight">{P.remarkTitle}</h2>
          <p className="text-slate-500">{doNo}</p>
        </div>
        <button type="button" onClick={() => dialog.current?.close()} aria-label={t.close} className="text-xl leading-none text-slate-400 hover:text-slate-900">
          ×
        </button>
      </div>

      <div className="max-h-[75dvh] overflow-y-auto px-5 py-4">
        <form action={save} className="space-y-3">
          <input type="hidden" name="do_id" value={doId} />
          <div>
            <label className="label" htmlFor={`reason-${doId}`}>{P.reason}</label>
            <input id={`reason-${doId}`} name="reason" required placeholder={P.reasonPh} className="input" />
          </div>
          <div>
            <label className="label" htmlFor={`todo-${doId}`}>{P.todo}</label>
            <select
              id={`todo-${doId}`}
              name="todo"
              required
              value={todo}
              onChange={(e) => setTodo(e.target.value as OutstandingTodo)}
              className="input"
            >
              <option value="" disabled>{P.choose}</option>
              {(Object.keys(t.todo) as OutstandingTodo[]).map((k) => (
                <option key={k} value={k}>{t.todo[k]}</option>
              ))}
            </select>
          </div>
          {todo === "other" && (
            <div>
              <label className="label" htmlFor={`other-${doId}`}>{P.otherTodo}</label>
              <input id={`other-${doId}`} name="todo_other" required placeholder={P.otherPh} className="input" />
            </div>
          )}
          <div>
            <label className="label" htmlFor={`desc-${doId}`}>
              {P.description} <span className="font-normal text-slate-400">{P.optional}</span>
            </label>
            <textarea id={`desc-${doId}`} name="description" rows={2} className="input" />
          </div>
          {error && <p className="text-rose-600">{error}</p>}
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => dialog.current?.close()} className="btn-secondary">{t.cancel}</button>
            <button disabled={pending} className="btn-primary">{pending ? t.saving : t.save}</button>
          </div>
        </form>
      </div>
    </dialog>
  );
}
