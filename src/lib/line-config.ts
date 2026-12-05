import "server-only";
import { db } from "./db";

/** LINEの合鍵。管理画面（施設設定 → LINE連携）で入れた値を優先し、なければ環境変数 */
export async function lineKeys() {
  const s = await db.setting.findUnique({
    where: { id: 1 },
    select: { lineMessagingToken: true, lineMessagingSecret: true, lineLoginChannelId: true, lineLoginSecret: true },
  });
  return {
    token: s?.lineMessagingToken || process.env.LINE_MESSAGING_TOKEN || "",
    secret: s?.lineMessagingSecret || process.env.LINE_MESSAGING_SECRET || "",
    loginId: s?.lineLoginChannelId || process.env.LINE_CHANNEL_ID || "",
    loginSecret: s?.lineLoginSecret || process.env.LINE_CHANNEL_SECRET || "",
  };
}
