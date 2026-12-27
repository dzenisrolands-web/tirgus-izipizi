import sharp from "sharp";
import { randomUUID } from "node:crypto";
import { cabinetFailure, cabinetIdentity, cabinetJson, readBounded } from "./server";
import { CabinetError } from "./validation";

export async function decodeLockerImage(bytes: Uint8Array): Promise<Buffer> {
  const data = Buffer.from(bytes);
  const png = data.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]));
  const jpeg = data[0] === 255 && data[1] === 216 && data[2] === 255;
  const webp = data.subarray(0, 4).toString("ascii") === "RIFF" && data.subarray(8, 12).toString("ascii") === "WEBP";
  if (!data.length || data.length > 4 * 1024 * 1024 || !(png || jpeg || webp)) throw new CabinetError(400, "INVALID_IMAGE", "Izvēlies JPEG, PNG vai WebP attēlu līdz 4 MB.");
  try {
    const image = sharp(data, { limitInputPixels: 20_000_000, failOn: "warning", animated: false });
    const info = await image.metadata();
    if (!["jpeg", "png", "webp"].includes(info.format ?? "") || !info.width || !info.height
      || info.width > 6000 || info.height > 6000 || (info.pages ?? 1) !== 1) throw new Error("Unsupported image");
    // Decode + re-encode; never preserve EXIF/GPS, SVG, original names or bytes.
    const result = await image.rotate().resize({ width: 2400, height: 2400, fit: "inside", withoutEnlargement: true }).webp({ quality: 85 }).toBuffer();
    if (result.length > 2 * 1024 * 1024) throw new Error("Output too large");
    return result;
  } catch { throw new CabinetError(400, "INVALID_IMAGE", "Attēlu nevar droši nolasīt. Izmanto statisku attēlu līdz 6000 × 6000 pikseļiem."); }
}
export async function handleImage(req: Request) {
  try {
    const { client } = await cabinetIdentity(req, "admin");
    const contentType = req.headers.get("content-type");
    if (!contentType?.toLowerCase().startsWith("multipart/form-data;")) throw new CabinetError(415, "INVALID_IMAGE", "Nepieciešams attēla fails.");
    const bounded = await readBounded(req, 4 * 1024 * 1024 + 65536);
    let form: FormData;
    try { form = await new Request(req.url, { method: "POST", headers: { "content-type": contentType }, body: Buffer.from(bounded) }).formData(); }
    catch { throw new CabinetError(400, "INVALID_IMAGE", "Neizdevās nolasīt failu."); }
    const file = form.get("file");
    if (!(file instanceof File) || [...form.keys()].length !== 1 || !["image/jpeg", "image/png", "image/webp"].includes(file.type)) {
      throw new CabinetError(400, "INVALID_IMAGE", "Izvēlies vienu JPEG, PNG vai WebP attēlu.");
    }
    const image = await decodeLockerImage(new Uint8Array(await file.arrayBuffer()));
    const path = `${randomUUID()}.webp`;
    const { error } = await client.storage.from("fr-lockers").upload(path, image, { contentType: "image/webp", upsert: false, cacheControl: "86400" });
    if (error) throw new CabinetError(503, "IMAGE_UNAVAILABLE", "Attēls nav apstiprināts kā saglabāts. Pārbaudi attēlu krātuves pieejamību.");
    return cabinetJson({ ok: true, path });
  } catch (error) { return cabinetFailure(error); }
}
