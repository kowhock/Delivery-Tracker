import "server-only";
import sharp, { type Sharp } from "sharp";
import type { SupabaseClient } from "@supabase/supabase-js";
import { collageLayout } from "./collage-layout";

/**
 * One JPG of a DO's photos (paths in the "pod" bucket), laid out by collageLayout: each photo whole
 * inside its box (no cropping), turned the right way up, on white. Throws if a photo can't be downloaded.
 */
export async function buildCollage(supabase: SupabaseClient, paths: string[], max: number, quality = 85): Promise<{ canvas: Sharp; jpg: Buffer }> {
  const photos = await Promise.all(
    paths.slice(0, max).map(async (path) => {
      const { data, error } = await supabase.storage.from("pod").download(path);
      if (error || !data) throw new Error(error?.message ?? "download failed");
      return Buffer.from(await data.arrayBuffer());
    })
  );
  const layout = collageLayout(photos.length, max);
  const tiles = await Promise.all(
    photos.map(async (buf, i) => {
      const c = layout.cells[i];
      const input = await sharp(buf).rotate().resize(c.width, c.height, { fit: "contain", background: "#ffffff" }).toBuffer();
      return { input, left: c.left, top: c.top };
    })
  );
  const canvas = sharp({ create: { width: layout.width, height: layout.height, channels: 3, background: "#ffffff" } }).composite(tiles);
  const jpg = await canvas.clone().jpeg({ quality, mozjpeg: true }).toBuffer();
  return { canvas, jpg };
}
