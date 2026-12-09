import "server-only";
import { NextResponse } from "next/server";
import type { ZodType, ZodTypeDef } from "zod";
import { getAppUser, type AppUser } from "./auth";

/** 共有（骨格・結果・静止画6枚）を含めた本文の上限 */
export const MAX_BODY_BYTES = 4 * 1024 * 1024;
const SMALL_BODY_BYTES = 64 * 1024;

export class ApiError extends Error {
  constructor(
    public status: number,
    public code: string,
    message?: string,
    public extra?: Record<string, unknown>,
  ) {
    super(message ?? code);
  }
}

export const unauthorized = () => new ApiError(401, "unauthorized", "ログインが必要です");
export const forbidden = (msg = "この操作はできません") => new ApiError(403, "forbidden", msg);
export const notFound = () => new ApiError(404, "not_found", "見つかりません");

const noStore = { "Cache-Control": "no-store" };
export const json = (data: unknown, status = 200) => NextResponse.json(data, { status, headers: noStore });

/** ハンドラを包んで、ApiError を JSON に変える */
export function handle<A extends unknown[]>(fn: (...args: A) => Promise<Response>) {
  return async (...args: A): Promise<Response> => {
    try {
      return await fn(...args);
    } catch (e) {
      if (e instanceof ApiError) return json({ error: e.code, message: e.message, ...e.extra }, e.status);
      console.error("[swinglab api]", e);
      return json({ error: "server_error", message: "サーバーでエラーが発生しました" }, 500);
    }
  };
}

export async function requireAppUser(req: Request): Promise<AppUser> {
  const u = await getAppUser(req);
  if (!u) throw unauthorized();
  return u;
}

const tooLarge = () => new ApiError(413, "too_large", "送るデータが大きすぎます");

/** 本文を上限まで読む（Content-Length がない・偽っている場合も、上限を超えた時点で読むのをやめる） */
export async function readTextLimited(req: Request, maxBytes: number): Promise<string> {
  const len = Number(req.headers.get("content-length") ?? "0");
  if (len > maxBytes) throw tooLarge();
  if (!req.body) return "";
  const reader = req.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > maxBytes) {
      await reader.cancel().catch(() => {});
      throw tooLarge();
    }
    chunks.push(value);
  }
  return Buffer.concat(chunks).toString("utf8");
}

/** JSON本文を大きさの上限つきで読み、zod で検証する */
export async function readJson<T>(req: Request, schema: ZodType<T, ZodTypeDef, unknown>, maxBytes = SMALL_BODY_BYTES): Promise<T> {
  const text = await readTextLimited(req, maxBytes);
  let raw: unknown;
  try {
    raw = text ? JSON.parse(text) : {};
  } catch {
    throw new ApiError(400, "invalid_json", "JSONの形式が正しくありません");
  }
  const r = schema.safeParse(raw);
  if (!r.success) {
    throw new ApiError(400, "invalid_input", "入力が正しくありません", {
      issues: r.error.issues.slice(0, 20).map((i) => ({ path: i.path.join("."), message: i.message })),
    });
  }
  return r.data;
}
