/** API のエラー → 画面の文言（ja.ts） */
import { ApiError } from '../api/client';
import { common, fmt, s01 } from '../copy/ja';
import { missing } from '../copy/missing';
import { formatDateTime } from './format';

export function loginErrorText(e: unknown): string {
  if (!(e instanceof ApiError)) return missing.auth.failed;
  switch (e.code) {
    case 'not_member':
      return s01.errors.notMember;
    case 'withdrawn':
      return s01.errors.withdrawn;
    case 'locked':
      return fmt(s01.errors.locked, { time: e.until ? formatDateTime(e.until) : '' });
    case 'invalid_credentials':
    case 'unauthorized':
      return s01.errors.badCredentials;
    case 'must_change_password':
      return s01.errors.mustChangePassword;
    case 'network':
      return s01.errors.offline;
    case 'not_configured':
      return missing.auth.notConfigured;
    default:
      return missing.auth.failed;
  }
}

export function apiErrorText(e: unknown): string {
  if (e instanceof ApiError) {
    if (e.code === 'network') return common.networkError;
    if (e.code === 'unauthorized') return s01.errors.sessionExpired;
    if (e.code === 'not_configured') return missing.auth.notConfigured;
    if (e.code === 'consent_required') return missing.consent.required;
    if (e.code === 'too_large') return missing.s13.tooLarge;
    // サーバーの message は画面に出せる日本語（server-api.md）
    if (e.status > 0 && e.message && e.message !== e.code) return e.message;
  }
  return common.networkError;
}
