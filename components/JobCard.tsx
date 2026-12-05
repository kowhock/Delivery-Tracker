"use client";

import { useEffect, useState, useTransition } from "react";
import { createClient } from "@/lib/supabase/client";
import { markDelivered, markFailed, startDelivery, tripOut } from "@/app/actions";
import { DoBadge } from "./StatusBadge";
import { fmtQty, mapAddress, mapsLinks, phoneTail, splitPhones } from "@/lib/format";
import { MESSAGES, whatsappLinks } from "@/lib/whatsapp";
import { TIME_SLOTS, type DeliveryOrder } from "@/lib/types";
import { DICT, type Lang } from "@/lib/i18n";
import { pointsVisible } from "@/lib/commission";
import { itemNoteLines } from "@/lib/item-note";

type Dict = (typeof DICT)[Lang];

// Saved in English (the office reads them); the driver sees them in their language.
const FAIL_REASONS = ["Customer not available", "Shop closed", "Wrong / unclear address", "Customer rejected goods", "Vehicle problem", "Other"];

/**
 * `locked`: the DO's day has passed, so the driver can't Start, Deliver or Fail it (the office completes it on the trip form).
 * `showPoints`: false for drivers of a branch with points off — no ⭐ points on the card.
 * `tripStart`: Pengerang — Start delivery on this DO starts every DO of its trip together (tripOut),
 * and records when the lorry left the branch. Delivered stays per DO.
 */
export function JobCard({ job, driverName, lang = "en", locked = false, showPoints = true, tripStart = false }: { job: DeliveryOrder; driverName: string; lang?: Lang; locked?: boolean; showPoints?: boolean; tripStart?: boolean }) {
  const t = DICT[lang];
  const [mode, setMode] = useState<"idle" | "deliver" | "fail">("idle");
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);

  const msgData = { customer_name: job.customer_name, so_no: job.so_no, do_no: job.do_no, driverName };
  // A DO can list several numbers ("011-20678939/011-25735119"): a button each, told apart by the last digits.
  const phones = splitPhones(job.contact_phone);
  const tail = (n: string, many: boolean) => (many ? ` ${phoneTail(n)}` : "");
  const waOnTheWay = whatsappLinks(job.contact_phone, MESSAGES.out_for_delivery(msgData));
  const waDelivered = whatsappLinks(job.contact_phone, MESSAGES.delivered(msgData));
  // The office's typed address goes to the exact spot Google found for it.
  const address = mapAddress(job);
  const noteLines = itemNoteLines(job.item_note);
  const spot = job.map_address && job.geo_lat != null && job.geo_lng != null && job.geo_input === address ? { lat: job.geo_lat, lng: job.geo_lng } : null;
  const maps = address ? mapsLinks(address, spot) : null;
  const finished = job.status === "delivered";

  const run = (fn: () => Promise<void>) =>
    start(async () => {
      setError(null);
      try {
        await fn();
        setMode("idle");
      } catch (e) {
        setError(e instanceof Error ? e.message : t.somethingWrong);
      }
    });

  return (
    <article className={`card overflow-hidden ${finished ? "opacity-70" : ""}`}>
      <div className="space-y-3 p-4">
        <div className="flex items-start justify-between gap-2">
          <div>
            <p className="text-xs text-slate-500">
              {job.do_no}
              {showPoints && pointsVisible(job.status) && (
                <span className="ml-1.5 rounded bg-kh-yellow/25 px-1.5 font-medium text-slate-900">
                  ⭐ {job.points == null ? t.ptsPending : t.pts(job.points)}
                </span>
              )}
            </p>
            <h2 className="text-lg font-semibold leading-tight text-slate-900">{job.customer_name}</h2>
          </div>
          <DoBadge status={job.status} label={t.status[job.status]} />
        </div>

        {address && <p className="text-sm text-slate-700">{address}</p>}
        {job.map_address && job.address && <p className="text-xs text-slate-400">AutoCount: {job.address}</p>}
        {job.time_slot && <p className="text-sm font-medium text-sky-700">🕒 {t.estimated(TIME_SLOTS[job.time_slot])}</p>}
        {job.instructions && <p className="rounded-xl bg-violet-50 px-3 py-2 text-sm text-violet-900">📋 {job.instructions}</p>}
        {job.remarks && <p className="rounded-xl bg-amber-50 px-3 py-2 text-sm text-amber-900">📝 {job.remarks}</p>}

        {!finished && (
          <div className="grid grid-cols-3 gap-2">
            {maps && <a href={maps.waze} className="btn-neutral px-2">Waze</a>}
            {maps && <a href={maps.google} className="btn-neutral px-2">Maps</a>}
            {phones.map((n) => <a key={n} href={`tel:+${n}`} className="btn-neutral px-2">{t.call}{tail(n, phones.length > 1)}</a>)}
            {!phones.length && job.contact_phone && <a href={`tel:${job.contact_phone.trim()}`} className="btn-neutral px-2">{t.call}</a>}
          </div>
        )}

        {/* The office's remarks on this DO ("+ Add remarks" on the Deliveries board), on any DO. */}
        {noteLines.length > 0 && (
          <div className="rounded-xl bg-amber-50 px-3 py-2 text-sm">
            <p className="font-medium text-amber-900">{t.officeRemarks}</p>
            <ul className="mt-1 space-y-1 text-amber-900">
              {noteLines.map((l, i) => <li key={i}>📝 {l}</li>)}
            </ul>
          </div>
        )}
        {(job.do_items?.length ?? 0) > 0 && <details className="rounded-xl bg-slate-50 px-3 py-2 text-sm">
          <summary className="cursor-pointer font-medium text-slate-700">{t.items(job.do_items?.length ?? 0)}</summary>
          <ul className="mt-2 space-y-1">
            {job.do_items?.map((i) => (
              <li key={i.id} className="flex justify-between gap-3">
                <span className="text-slate-600">{i.description || i.item_code}</span>
                <span className="font-medium tabular-nums">{fmtQty(i.qty)} {i.uom}</span>
              </li>
            ))}
          </ul>
        </details>}

        {job.failed_reason && job.status === "failed" && (
          <p className="text-sm text-rose-600">{t.failed(t.failReasons[job.failed_reason] ?? job.failed_reason)}</p>
        )}
        {error && <p className="text-sm text-rose-600">{error}</p>}
      </div>

      {/* Actions */}
      <div className="border-t border-slate-100 p-3">
        {locked && (job.status === "assigned" || job.status === "out_for_delivery") && (
          <p className="text-center text-sm text-amber-700">{t.datePassed}</p>
        )}

        {!locked && job.status === "assigned" && (
          <button disabled={pending} onClick={() => run(() => (tripStart ? tripOut(job.id) : startDelivery(job.id)))} className="btn-kh w-full py-3.5 text-base">
            {pending ? "…" : t.startDelivery}
          </button>
        )}

        {!locked && job.status === "out_for_delivery" && mode === "idle" && (
          <div className="space-y-2">
            {waOnTheWay.map((w) => (
              <a key={w.phone} href={w.href} target="_blank" className="btn-whatsapp w-full">{t.onTheWay}{tail(w.phone, waOnTheWay.length > 1)}</a>
            ))}
            <div className="grid grid-cols-2 gap-2">
              <button onClick={() => setMode("fail")} className="btn-neutral py-3 text-rose-600">{t.cantDeliver}</button>
              <button onClick={() => setMode("deliver")} className="btn-kh py-3">{t.delivered}</button>
            </div>
          </div>
        )}

        {mode === "deliver" && <DeliverForm t={t} pending={pending} onCancel={() => setMode("idle")} onSubmit={(files, note) =>
          run(async () => {
            // All photos go up together; the first is the one the customer gets on WhatsApp.
            const stamp = Date.now();
            // Photos picked from the gallery get "-g" so the office can see they weren't taken live (lib/collage-layout.ts).
            const paths = await Promise.all(files.map(({ file, gallery }, i) => uploadPhoto(`${job.id}/${stamp}-${i}${gallery ? "-g" : ""}.jpg`, file)));
            await markDelivered(job.id, paths[0] ?? null, note);
          })} />}

        {mode === "fail" && <FailForm t={t} pending={pending} onCancel={() => setMode("idle")} onSubmit={(reason) => run(() => markFailed(job.id, reason))} />}

        {finished && (
          job.wa_sent_at
            ? <p className="text-center text-sm text-emerald-700">{t.waSent}</p>
            : waDelivered.length
              ? <div className="space-y-2">{waDelivered.map((w) => (
                  <a key={w.phone} href={w.href} target="_blank" className="btn-whatsapp w-full">{t.sendDelivered}{tail(w.phone, waDelivered.length > 1)}</a>
                ))}</div>
              : <p className="text-center text-sm text-emerald-700">{t.deliveredDone}</p>
        )}

        {job.status === "failed" && (
          <p className="text-center text-xs text-slate-500">{t.willReschedule}</p>
        )}
      </div>
    </article>
  );
}

const MAX_PHOTOS = 6;

/** A photo for the delivery and whether it came from the phone's gallery (not the camera button). */
type PickedPhoto = { file: File; gallery: boolean };

function DeliverForm({ t, pending, onCancel, onSubmit }: { t: Dict; pending: boolean; onCancel: () => void; onSubmit: (files: PickedPhoto[], note: string) => void }) {
  const [files, setFiles] = useState<PickedPhoto[]>([]);
  const [note, setNote] = useState("");
  // Small previews so the driver can see what they took (and remove a bad one).
  const [previews, setPreviews] = useState<string[]>([]);
  useEffect(() => {
    const urls = files.map((f) => URL.createObjectURL(f.file));
    setPreviews(urls);
    return () => urls.forEach((u) => URL.revokeObjectURL(u));
  }, [files]);
  // Set when the camera/picker came back without a photo, so the driver knows to try the gallery.
  const [noPhoto, setNoPhoto] = useState(false);
  const onPick = (gallery: boolean) => (e: React.ChangeEvent<HTMLInputElement>) => {
    const picked = [...(e.target.files ?? [])].filter((f) => f.size > 0).map((file) => ({ file, gallery }));
    e.target.value = ""; // so the same photo can be picked again after removing it
    setNoPhoto(picked.length === 0);
    if (picked.length) setFiles((f) => [...f, ...picked].slice(0, MAX_PHOTOS));
  };
  return (
    <div className="space-y-3">
      {previews.length > 0 && (
        <div className="grid grid-cols-3 gap-2">
          {previews.map((url, i) => (
            <div key={url} className="relative">
              {/* eslint-disable-next-line @next/next/no-img-element -- local preview of the photo just taken */}
              <img src={url} alt="" className="aspect-square w-full rounded-lg border border-slate-200 object-cover" />
              <button
                type="button"
                onClick={() => setFiles(files.filter((_, k) => k !== i))}
                aria-label="Remove photo"
                className="absolute right-1 top-1 flex size-6 items-center justify-center rounded-full bg-black/60 text-xs text-white"
              >
                ✕
              </button>
            </div>
          ))}
        </div>
      )}
      {files.length < MAX_PHOTOS && (
        <>
          <label className="flex cursor-pointer items-center justify-center gap-2 rounded-xl border-2 border-dashed border-slate-300 bg-white p-4 text-sm font-medium text-slate-600">
            📷 {files.length ? t.addPhoto : t.takePhoto}
            <input type="file" accept="image/*" capture="environment" className="hidden" onChange={onPick(false)} />
          </label>
          {/* Fallback: on some phones the camera returns nothing (or the browser reloads while it's open),
              so the driver can take the photo with the camera app and pick it here instead. */}
          <label className="flex cursor-pointer items-center justify-center gap-2 rounded-xl border border-slate-200 bg-white p-2.5 text-sm text-slate-600">
            🖼️ {t.fromGallery}
            <input type="file" accept="image/*" multiple className="hidden" onChange={onPick(true)} />
          </label>
        </>
      )}
      {noPhoto && <p className="text-sm text-amber-700">{t.noPhotoReturned}</p>}
      <input value={note} onChange={(e) => setNote(e.target.value)} placeholder={t.receivedBy} className="input" />
      <div className="grid grid-cols-2 gap-2">
        <button onClick={onCancel} className="btn-neutral">{t.cancel}</button>
        <button disabled={pending} onClick={() => onSubmit(files, note)} className="btn-kh">{pending ? t.saving : t.confirm}</button>
      </div>
    </div>
  );
}

function FailForm({ t, pending, onCancel, onSubmit }: { t: Dict; pending: boolean; onCancel: () => void; onSubmit: (reason: string) => void }) {
  const [reason, setReason] = useState(FAIL_REASONS[0]);
  const [other, setOther] = useState("");
  return (
    <div className="space-y-3">
      <select value={reason} onChange={(e) => setReason(e.target.value)} className="input">
        {FAIL_REASONS.map((r) => <option key={r} value={r}>{t.failReasons[r] ?? r}</option>)}
      </select>
      {reason === "Other" && <input value={other} onChange={(e) => setOther(e.target.value)} placeholder={t.whatHappened} className="input" />}
      <div className="grid grid-cols-2 gap-2">
        <button onClick={onCancel} className="btn-neutral">{t.cancel}</button>
        <button disabled={pending} onClick={() => onSubmit(reason === "Other" ? other || "Other" : reason)} className="btn bg-rose-600 text-white hover:bg-rose-700">
          {pending ? t.saving : t.markFailed}
        </button>
      </div>
    </div>
  );
}

/** Shrinks the photo (saves drivers' mobile data) and uploads it to the "pod" bucket at `path` ("<do id>/….jpg"). */
async function uploadPhoto(path: string, file: File): Promise<string> {
  const blob = await shrinkImage(file);
  const { error } = await createClient().storage.from("pod").upload(path, blob, { contentType: "image/jpeg" });
  if (error) throw new Error("Photo upload failed: " + error.message);
  return path;
}

async function shrinkImage(file: File, max = 1280): Promise<Blob> {
  try {
    const bmp = await createImageBitmap(file);
    const scale = Math.min(1, max / Math.max(bmp.width, bmp.height));
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(bmp.width * scale);
    canvas.height = Math.round(bmp.height * scale);
    canvas.getContext("2d")!.drawImage(bmp, 0, 0, canvas.width, canvas.height);
    return await new Promise((res, rej) => canvas.toBlob((b) => (b ? res(b) : rej()), "image/jpeg", 0.75));
  } catch {
    return file; // fall back to the original if the browser can't resize it
  }
}
