/**
 * courtbase `/api/swinglab/*` の型（swinglab/docs/contracts.md 6章・docs/server-api.md・courtbase の src/app/api/swinglab/ に合わせた）。
 * 「想定」と書いた所はサーバーにまだ無いもの。
 */
import type { AnalysisResult, Hand, PoseTrack, Stroke, View } from '../analysis/types';
import type { RallySharePayload } from '../lib/rallyView';

export type UserKind = 'member' | 'staff';

export type ApiUser = {
  kind: UserKind;
  id: string;
  name: string;
  role?: string;
  /** 会員：18歳未満の本人 */
  minor?: boolean;
  /** 会員：閲覧のみ（子ども本人の LINE。共有・コメント・取り消し・データ削除・同意の変更は 403 junior_read_only） */
  readOnly?: boolean;
  /** スタッフ：会員への送付・コメントができるか（false のとき送付・コメントは 403 not_coach） */
  canCoach?: boolean;
};
export type ApiPerson = { id: string; name: string };

export type AuthResponse = { token: string; expiresAt?: string; user: ApiUser };

export type MeResponse = {
  user: ApiUser;
  /** 保護者のとき：子ども（ジュニア） */
  children?: ApiPerson[];
  /** 会員のとき：送り先候補のコーチ（在籍クラスの担当 inCharge が先頭） */
  coaches?: (ApiPerson & { inCharge?: boolean })[];
};

/** コーチの書き込みのペン色（design-system 4.9） */
export type PenColor = 'magenta' | 'cyan' | 'lime';
/** 書き込み：正規化座標（0〜1）の折れ線の集まり。円・矢印・角度も折れ線にして送る */
export type Drawing = { color: PenColor; strokes: [number, number][][] };

export type StillUpload = { t: number; jpegBase64: string };

export type CreateSwingShareRequest = {
  kind?: 'swing';
  memberId: string;
  /** 省くと施設宛て（在籍中のスタッフ全員が見られる） */
  coachId?: string;
  stroke: Stroke;
  hand: Hand;
  view: View;
  recordedAt: string;
  result: AnalysisResult;
  track: PoseTrack;
  /** 最大6枚・各200KB以下 */
  stills: StillUpload[];
  note?: string;
};
/** ラリー分析の共有（rally-spec §6.3）。動画・骨格の時系列・ボールの全軌道・画面の座標は送らない */
export type CreateRallyShareRequest = {
  kind: 'rally';
  memberId: string;
  coachId?: string;
  hand: Hand;
  recordedAt: string;
  rally: RallySharePayload;
  /** 任意・既定オフ。最大6枚・各200KB以下 */
  stills: StillUpload[];
  note?: string;
};
export type CreateShareRequest = CreateSwingShareRequest | CreateRallyShareRequest;
export type CreateShareResponse = { id: string };

export type ShareBox = 'inbox' | 'sent' | 'all';
export type ShareStatusFilter = 'unread' | 'waiting' | 'all';

export type ShareListItem = {
  id: string;
  memberId: string;
  memberName: string;
  /** ジュニアのとき保護者の名前 */
  guardianName?: string | null;
  coach?: ApiPerson | null;
  toFacility?: boolean;
  from?: 'member' | 'staff';
  /** 'rally' はラリー分析の共有（古いサーバーは返さない＝スイング解析） */
  kind?: 'swing' | 'rally';
  /** ラリーの共有では null */
  stroke: Stroke | null;
  hand?: Hand;
  view?: View | null;
  /** ラリーの共有の一覧用の値（S14・S28） */
  /** lowRallies：打った球をうまく見分けられなかったラリーの数（selfShots などには入れていない。前の共有には無い） */
  rally?: { selfShots: number; deep: { count: number; of: number }; speed: { measured: number; total: number }; lowRallies?: number } | null;
  recordedAt?: string;
  createdAt: string;
  updatedAt?: string;
  /** reference：確かめ待ちのルールの注意・要確認（参考）の件数。サーバーが result から数え直したもの（無い版もある） */
  counts: { alert: number; caution: number; reference?: number; ok?: number; unknown?: number };
  confidence?: 'high' | 'medium' | 'low' | null;
  commentCount?: number;
  lastComment?: { excerpt: string; at: string; by: 'member' | 'staff' } | null;
  unread: boolean;
  /** 返信待ち：相手が最後に書き、自分がまだ返していない */
  waiting?: boolean;
};
export type ShareListResponse = { items: ShareListItem[]; unreadCount?: number; nextBefore?: string | null };
export type ShareListQuery = { status?: ShareStatusFilter; memberId?: string; stroke?: Stroke; limit?: number; before?: string };

export type CommentAuthorKind = 'member' | 'staff';

export type ShareComment = {
  id: string;
  author: { kind: CommentAuthorKind; id: string; name: string; asGuardian?: boolean } | null;
  mine?: boolean;
  /** 削除されたコメントは deleted: true, body: null */
  deleted?: boolean;
  body: string | null;
  t?: number | null;
  drawing?: Drawing | null;
  createdAt: string;
};

type ShareDetailBase = ShareListItem & {
  note?: string | null;
  sharedBy?: ApiPerson | null;
  createdBy?: ApiPerson | null;
  hand: Hand;
  stills: { id?: string; t: number; jpegBase64: string }[];
  comments: ShareComment[];
};
/** 本体：一覧の項目＋中身＋コメント・書き込み */
export type SwingShareDetail = ShareDetailBase & { kind?: 'swing'; stroke: Stroke; view: View; result: AnalysisResult; track: PoseTrack };
/** ラリーの共有：result に RallySharePayload（骨格は無い） */
export type RallyShareDetail = ShareDetailBase & { kind: 'rally'; result: RallySharePayload; track?: null };
export type ShareDetail = SwingShareDetail | RallyShareDetail;

export type PostCommentRequest = { body: string; t?: number; drawing?: Drawing };
export type PostCommentResponse = { id: string; createdAt: string };

/** 同意（SwingConsent） */
export type Consent = {
  memberId: string;
  minor: boolean;
  termsVersion: string | null;
  termsAgreedAt: string | null;
  receiveFromCoach: boolean;
  shareStills: boolean;
  guardianConsent: { guardianId: string; at: string } | null;
  canShare: boolean;
  updatedAt?: string | null;
};
export type ConsentResponse = { consent: Consent };
export type PutConsentRequest = {
  memberId?: string;
  termsVersion?: string;
  receiveFromCoach?: boolean;
  shareStills?: boolean;
  guardianConsent?: boolean;
};
export type PutConsentResponse = { consent: Consent; revokedShares?: number };

/** （想定・サーバーに未実装）GET /api/swinglab/members：コーチが選べる在籍中（ACTIVE）の会員 */
export type MembersResponse = {
  members: { id: string; name: string; junior?: boolean; className?: string | null; myClass?: boolean }[];
};

/** エラーの形：{ error: コード, message?, lockedUntil?, issues? } */
export type ApiErrorCode =
  | 'not_member'
  | 'withdrawn'
  | 'locked'
  | 'invalid_credentials'
  | 'must_change_password'
  | 'consent_required'
  | 'unauthorized'
  | 'forbidden'
  | 'not_found'
  | 'invalid_input'
  | 'invalid_json'
  | 'invalid_code'
  | 'invalid_coach'
  | 'invalid_member'
  | 'invalid_pkce'
  | 'invalid_state'
  | 'junior_read_only'
  | 'not_coach'
  | 'too_large'
  | 'network'
  | 'not_configured'
  | 'server_error';
