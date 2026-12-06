/**
 * courtbase `/api/swinglab/*` の型（swinglab/docs/contracts.md 6章）。
 * 契約で形が決まっていない所（一覧の1行・本体の中身・エラーの形）は、開発部（アプリ側）の想定を書いて
 * 「// 想定」と印を付けた。サーバー側と食い違ったらここを直す。
 */
import type { AnalysisResult, Hand, PoseTrack, Stroke, View } from '../analysis/types';

export type UserKind = 'member' | 'staff';

export type ApiUser = { kind: UserKind; id: string; name: string };
export type ApiPerson = { id: string; name: string };

export type AuthResponse = { token: string; user: ApiUser };

export type MeResponse = {
  user: ApiUser;
  /** 保護者のとき：子ども（ジュニア） */
  children?: ApiPerson[];
  /** 会員のとき：送り先候補のコーチ（在籍クラスの担当が先頭） */
  coaches?: ApiPerson[];
};

/** コーチの書き込みのペン色（design-system 4.9） */
export type PenColor = 'magenta' | 'cyan' | 'lime';
/** 書き込み：正規化座標（0〜1）の折れ線の集まり。円・矢印・角度も折れ線にして送る */
export type Drawing = { color: PenColor; strokes: [number, number][][] };

export type StillUpload = { t: number; jpegBase64: string };

export type CreateShareRequest = {
  memberId: string;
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
export type CreateShareResponse = { id: string };

export type ShareBox = 'inbox' | 'sent' | 'all';
export type ShareStatusFilter = 'unread' | 'waiting' | 'all';

/** 一覧の1行（想定：契約は「判定の件数、ストローク、日時、未読」） */
export type ShareListItem = {
  id: string;
  memberId: string;
  memberName: string;
  /** ジュニアのとき保護者の名前 */
  guardianName?: string | null;
  junior?: boolean;
  className?: string | null;
  coachName?: string | null;
  stroke: Stroke;
  hand?: Hand;
  view?: View;
  createdAt: string;
  updatedAt?: string;
  counts: { alert: number; caution: number; ok: number; unknown: number };
  confidenceLevel?: 'high' | 'medium' | 'low';
  unread: boolean;
  /** 会員から新しいコメントがあり、コーチが返していない */
  waiting?: boolean;
  lastComment?: { body: string; authorKind: CommentAuthorKind } | null;
};
export type ShareListResponse = { shares: ShareListItem[] };

export type CommentAuthorKind = 'member' | 'guardian' | 'staff';

export type ShareComment = {
  id: string;
  author: { kind: CommentAuthorKind; id: string; name: string };
  body: string;
  t?: number | null;
  drawing?: Drawing | null;
  createdAt: string;
  deleted?: boolean;
};

/** 本体（想定）：共有の中身＋コメント＋書き込み。静止画はサーバーの短時間の署名付きURL */
export type ShareDetail = {
  id: string;
  memberId: string;
  memberName: string;
  guardianName?: string | null;
  junior?: boolean;
  coachId?: string | null;
  coachName?: string | null;
  stroke: Stroke;
  hand: Hand;
  view: View;
  recordedAt: string;
  createdAt: string;
  note?: string | null;
  result: AnalysisResult;
  track: PoseTrack;
  stills: { t: number; url: string }[];
  revoked?: boolean;
};
export type ShareDetailResponse = { share: ShareDetail; comments: ShareComment[] };

export type PostCommentRequest = { body: string; t?: number; drawing?: Drawing };
export type PostCommentResponse = { comment: ShareComment };

/** エラーの形（想定）：{ error: コード, message?, until? } */
export type ApiErrorCode =
  | 'not_member'
  | 'withdrawn'
  | 'locked'
  | 'bad_credentials'
  | 'must_change_password'
  | 'unauthorized'
  | 'forbidden'
  | 'not_found'
  | 'invalid'
  | 'network'
  | 'not_configured'
  | 'server';

/** （想定・契約外）GET /api/swinglab/members：コーチが選べる在籍中（ACTIVE）の会員 */
export type MembersResponse = {
  members: { id: string; name: string; junior?: boolean; className?: string | null; myClass?: boolean }[];
};
