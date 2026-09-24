import { createHash, createHmac, randomUUID } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";

/**
 * ALMACENAMIENTO DE ARCHIVOS (fotos de publicaciones, deuda D24)
 *
 * Dos destinos, elegidos por variables de entorno:
 *
 * - S3 compatible (DigitalOcean Spaces, AWS S3, Cloudflare R2) si estan
 *   S3_ENDPOINT, S3_BUCKET, S3_ACCESS_KEY, S3_SECRET_KEY y S3_PUBLIC_URL. Es lo
 *   que va en produccion: el disco de un contenedor se borra en cada despliegue.
 * - Disco local (UPLOAD_DIR, por defecto ./uploads) en cualquier otro caso:
 *   desarrollo o un unico servidor con disco persistente. Se sirve por
 *   /api/uploads/<clave>.
 *
 * La subida a S3 se firma a mano (AWS Signature V4) con node:crypto en vez de
 * sumar el SDK de AWS: es una sola operacion (PUT de un objeto) y el SDK pesa
 * varios megas.
 *
 * Solo imagenes, reconocidas por sus primeros bytes y no por la extension ni
 * el Content-Type que manda el navegador, que se falsifican. SVG queda afuera
 * a proposito: puede llevar codigo.
 */

export const MAX_UPLOAD_BYTES = 8 * 1024 * 1024;

const TYPES = {
  jpg: "image/jpeg",
  png: "image/png",
  webp: "image/webp",
} as const;
type Ext = keyof typeof TYPES;

/** Tipo real de la imagen por su firma de bytes, o null si no es una admitida. */
export function detectImage(bytes: Uint8Array): Ext | null {
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return "jpg";
  if (
    bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47
  ) {
    return "png";
  }
  const ascii = (from: number, to: number) => String.fromCharCode(...bytes.slice(from, to));
  if (ascii(0, 4) === "RIFF" && ascii(8, 12) === "WEBP") return "webp";
  return null;
}

/** Claves generadas por el servidor: `<orgId>/<uuid>.<ext>`. Nada del usuario. */
const KEY_PATTERN = /^[a-z0-9]{10,40}\/[0-9a-f-]{36}\.(jpg|png|webp)$/;
export const isValidKey = (key: string) => KEY_PATTERN.test(key);

export function contentTypeFor(key: string): string {
  const ext = key.split(".").pop() as Ext;
  return TYPES[ext] ?? "application/octet-stream";
}

const localDir = () => path.resolve(process.env.UPLOAD_DIR ?? "uploads");

function s3Config() {
  const { S3_ENDPOINT, S3_BUCKET, S3_ACCESS_KEY, S3_SECRET_KEY, S3_PUBLIC_URL } = process.env;
  if (!S3_ENDPOINT || !S3_BUCKET || !S3_ACCESS_KEY || !S3_SECRET_KEY || !S3_PUBLIC_URL) {
    return null;
  }
  return {
    endpoint: S3_ENDPOINT.replace(/\/$/, ""),
    bucket: S3_BUCKET,
    accessKey: S3_ACCESS_KEY,
    secretKey: S3_SECRET_KEY,
    publicUrl: S3_PUBLIC_URL.replace(/\/$/, ""),
    region: process.env.S3_REGION ?? "us-east-1",
  };
}

const sha256 = (data: string | Uint8Array) => createHash("sha256").update(data).digest("hex");
const hmac = (key: string | Buffer, data: string) => createHmac("sha256", key).update(data).digest();

/**
 * Firma AWS Signature V4 de un PUT de objeto (path-style). Exportada para
 * poder probarla contra el vector del ejemplo oficial de AWS.
 */
export function signS3Put(params: {
  host: string;
  path: string;
  region: string;
  accessKey: string;
  secretKey: string;
  body: Uint8Array;
  contentType: string;
  amzDate: string; // AAAAMMDDTHHMMSSZ
}): Record<string, string> {
  const date = params.amzDate.slice(0, 8);
  const payloadHash = sha256(params.body);
  const headers: Record<string, string> = {
    "content-type": params.contentType,
    host: params.host,
    "x-amz-acl": "public-read",
    "x-amz-content-sha256": payloadHash,
    "x-amz-date": params.amzDate,
  };
  const signed = Object.keys(headers).sort();
  const canonical = [
    "PUT",
    params.path,
    "",
    ...signed.map((h) => `${h}:${headers[h]}`),
    "",
    signed.join(";"),
    payloadHash,
  ].join("\n");
  const scope = `${date}/${params.region}/s3/aws4_request`;
  const toSign = ["AWS4-HMAC-SHA256", params.amzDate, scope, sha256(canonical)].join("\n");
  const kSigning = hmac(
    hmac(hmac(hmac(`AWS4${params.secretKey}`, date), params.region), "s3"),
    "aws4_request",
  );
  const signature = createHmac("sha256", kSigning).update(toSign).digest("hex");
  return {
    ...headers,
    authorization: `AWS4-HMAC-SHA256 Credential=${params.accessKey}/${scope}, SignedHeaders=${signed.join(";")}, Signature=${signature}`,
  };
}

/** Guarda una imagen ya validada y devuelve la URL con la que se muestra. */
export async function saveImage(orgId: string, bytes: Uint8Array, ext: Ext): Promise<string> {
  const key = `${orgId}/${randomUUID()}.${ext}`;
  const s3 = s3Config();

  if (s3) {
    const url = new URL(`${s3.endpoint}/${s3.bucket}/${key}`);
    const headers = signS3Put({
      host: url.host,
      path: url.pathname,
      region: s3.region,
      accessKey: s3.accessKey,
      secretKey: s3.secretKey,
      body: bytes,
      contentType: TYPES[ext],
      amzDate: new Date().toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, ""),
    });
    delete headers.host; // lo pone fetch
    const res = await fetch(url, { method: "PUT", headers, body: Buffer.from(bytes) });
    if (!res.ok) {
      throw new Error(`El almacenamiento rechazo la foto (${res.status}).`);
    }
    return `${s3.publicUrl}/${key}`;
  }

  const file = path.join(localDir(), key);
  await mkdir(path.dirname(file), { recursive: true });
  await writeFile(file, bytes);
  return `/api/uploads/${key}`;
}

/** Lee una imagen del disco local. La clave ya tiene que venir validada. */
export async function readLocalImage(key: string): Promise<Buffer | null> {
  if (!isValidKey(key)) return null;
  try {
    return await readFile(path.join(localDir(), key));
  } catch {
    return null;
  }
}
