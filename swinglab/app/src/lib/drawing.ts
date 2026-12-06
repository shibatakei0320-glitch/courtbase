/**
 * コーチの書き込み（S10・S15）。契約（contracts.md 6章）の形 `{ color, strokes: [[x,y]...] }` に合わせ、
 * 円・矢印・角度も正規化座標（0〜1）の折れ線にして保存する（画像に焼き込まない → 画面サイズが違ってもずれない）。
 * 3点だけの折れ線は「角度」として扱い、表示のときに角度の数字を添える。
 */
import type { Drawing, PenColor } from '../api/types';

export type Pt = [number, number];
export type DrawTool = 'free' | 'line' | 'arrow' | 'circle' | 'angle';

const clamp01 = (x: number) => Math.min(1, Math.max(0, x));
const r4 = (x: number) => Math.round(x * 10000) / 10000;
export const normPt = (p: Pt): Pt => [r4(clamp01(p[0])), r4(clamp01(p[1]))];

/** 図形1つ → 折れ線（複数）。aspect = 幅/高さ（円が楕円にならないように） */
export function shapeToStrokes(tool: DrawTool, pts: Pt[], aspect = 1): Pt[][] {
  if (!pts.length) return [];
  switch (tool) {
    case 'free':
      return pts.length >= 2 ? [simplify(pts).map(normPt)] : [];
    case 'line':
      return pts.length >= 2 ? [[normPt(pts[0]), normPt(pts[pts.length - 1])]] : [];
    case 'arrow': {
      if (pts.length < 2) return [];
      const a = pts[0];
      const b = pts[pts.length - 1];
      const dx = (b[0] - a[0]) * aspect;
      const dy = b[1] - a[1];
      const len = Math.hypot(dx, dy);
      if (len === 0) return [];
      const head = Math.min(0.05, len * 0.35);
      const ang = Math.atan2(dy, dx);
      const wing = (s: number): Pt => [b[0] - (head * Math.cos(ang + s)) / aspect, b[1] - head * Math.sin(ang + s)];
      // 矢じりは2本の2点線（3点の折れ線にすると角度と区別できなくなるため）
      return [
        [normPt(a), normPt(b)],
        [normPt(b), normPt(wing(0.5))],
        [normPt(b), normPt(wing(-0.5))],
      ];
    }
    case 'circle': {
      if (pts.length < 2) return [];
      const c = pts[0];
      const e = pts[pts.length - 1];
      const r = Math.hypot((e[0] - c[0]) * aspect, e[1] - c[1]);
      if (r === 0) return [];
      const ring: Pt[] = [];
      for (let i = 0; i <= 32; i++) {
        const th = (i / 32) * Math.PI * 2;
        ring.push(normPt([c[0] + (r * Math.cos(th)) / aspect, c[1] + r * Math.sin(th)]));
      }
      return [ring];
    }
    case 'angle':
      return pts.length >= 3 ? [[normPt(pts[0]), normPt(pts[1]), normPt(pts[2])]] : [];
  }
}

/** 3点 a-b-c の b での角度（度）。aspect で画面の縦横比を戻してから測る */
export function angleDeg(a: Pt, b: Pt, c: Pt, aspect = 1): number {
  const v1 = [(a[0] - b[0]) * aspect, a[1] - b[1]];
  const v2 = [(c[0] - b[0]) * aspect, c[1] - b[1]];
  const d = Math.hypot(v1[0], v1[1]) * Math.hypot(v2[0], v2[1]);
  if (d === 0) return 0;
  const cos = (v1[0] * v2[0] + v1[1] * v2[1]) / d;
  return (Math.acos(Math.min(1, Math.max(-1, cos))) * 180) / Math.PI;
}

/** 手書きの点を間引く（近すぎる点を落とす。送るデータを小さくする） */
export function simplify(pts: Pt[], minDist = 0.004): Pt[] {
  if (pts.length <= 2) return pts;
  const out: Pt[] = [pts[0]];
  for (let i = 1; i < pts.length - 1; i++) {
    const l = out[out.length - 1];
    if (Math.hypot(pts[i][0] - l[0], pts[i][1] - l[1]) >= minDist) out.push(pts[i]);
  }
  out.push(pts[pts.length - 1]);
  return out;
}

export function makeDrawing(color: PenColor, strokes: Pt[][]): Drawing | null {
  const s = strokes.filter((x) => x.length >= 2);
  return s.length ? { color, strokes: s } : null;
}

/** 角度として表示する折れ線か（3点ちょうど） */
export const isAngleStroke = (s: Pt[]) => s.length === 3;

/** 1つのコメントにつき1色（契約の形）。色ごとに分けて複数コメントにする */
export function splitByColor(items: { color: PenColor; strokes: Pt[][] }[]): Drawing[] {
  const map = new Map<PenColor, Pt[][]>();
  for (const it of items) map.set(it.color, [...(map.get(it.color) ?? []), ...it.strokes]);
  return [...map].map(([color, strokes]) => ({ color, strokes }));
}
