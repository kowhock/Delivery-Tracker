import type { SupabaseClient } from "@supabase/supabase-js";
import { isGalleryPhoto } from "./collage-layout";

/** A proof-of-delivery photo link, and whether the driver picked it from the gallery (not taken with the camera). */
export type PodPhoto = { url: string; gallery: boolean };

/**
 * Signed links (valid 1 hour) to all of a DO's proof-of-delivery photos. They're stored as
 * "pod/<do id>/<time>-<n>.jpg" ("-g.jpg" if from the gallery); pod_photo_path on the DO is the first one (sent on WhatsApp).
 */
export async function podPhotoUrls(supabase: SupabaseClient, doId: string, firstPath: string | null): Promise<PodPhoto[]> {
  const { data: files } = await supabase.storage.from("pod").list(doId, { sortBy: { column: "name", order: "asc" } });
  const paths = (files ?? []).filter((f) => f.name.endsWith(".jpg")).map((f) => `${doId}/${f.name}`);
  if (!paths.length && firstPath) paths.push(firstPath);
  if (!paths.length) return [];
  const { data } = await supabase.storage.from("pod").createSignedUrls(paths, 3600);
  return (data ?? []).flatMap((d, i) => (d.signedUrl ? [{ url: d.signedUrl, gallery: isGalleryPhoto(d.path ?? paths[i]) }] : []));
}
