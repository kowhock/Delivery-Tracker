import { requireStaff } from "@/lib/auth";
import { OFFICE_COLLAGE_MAX, photoOrder } from "@/lib/collage-layout";
import { buildCollage } from "@/lib/pod-collage";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * "View all as one picture" in the DO popup / sales order page: every proof-of-delivery photo of a DO
 * in one JPG, opened in a new tab to look at, so the office needn't screenshot them one by one. Staff only, and only DOs they can see
 * (same check as getPodPhotoUrls). Made on the fly; nothing is saved.
 */
export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!UUID.test(id)) return new Response("Not found", { status: 404 });
  const { supabase } = await requireStaff();
  const { data: d } = await supabase.from("delivery_orders").select("do_no, pod_photo_path").eq("id", id).maybeSingle();
  if (!d?.pod_photo_path) return new Response("No delivery photo for this DO.", { status: 404 });

  const { data: files } = await supabase.storage.from("pod").list(id);
  const names = photoOrder((files ?? []).map((f) => f.name));
  const paths = names.length ? names.map((n) => `${id}/${n}`) : [d.pod_photo_path];
  try {
    const { jpg } = await buildCollage(supabase, paths, OFFICE_COLLAGE_MAX);
    const name = `${(d.do_no || "DO").replace(/[^\w.-]+/g, "_")}-POD.jpg`;
    return new Response(new Uint8Array(jpg), {
      headers: {
        "Content-Type": "image/jpeg",
        "Content-Disposition": `inline; filename="${name}"`, // shown in the tab, not downloaded
        "Cache-Control": "private, no-store",
      },
    });
  } catch (e) {
    console.error("POD collage failed:", e instanceof Error ? e.message : e);
    return new Response("Couldn't make the picture. Try again.", { status: 500 });
  }
}
