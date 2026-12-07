/** S16 設定・同意・データ削除 */
import Constants from 'expo-constants';
import { router, useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { Linking, Text, View } from 'react-native';

import { defaultRules } from '@/analysis/defaultRules';
import { confirmAsync, notify } from '@/components/confirm';
import { Body, Button, Card, H2, Meta, NavRow, Notice, Screen, ToggleRow } from '@/components/ui';
import { common, consent, fmt, juniorSelf, s16 } from '@/copy/ja';
import { missing } from '@/copy/missing';
import { apiErrorText } from '@/lib/apiErrors';
import { formatBytes, formatDateTime } from '@/lib/format';
import { useApp } from '@/state/app';
import { deleteAllLocal, storageSummary } from '@/storage/analyses';
import { TERMS_VERSION } from '@/storage/settings';
import type { Consent, PutConsentRequest } from '@/api/types';
import { colors, spacing, typography } from '@/theme';

export default function Settings() {
  const app = useApp();
  const { settings, updateSettings, me, role, api, token } = app;
  const [summary, setSummary] = useState({ count: 0, bytes: 0 });
  const [busy, setBusy] = useState<string | null>(null);
  const [consents, setConsents] = useState<Record<string, Consent>>({});
  const [consentError, setConsentError] = useState(false);

  // 同意はサーバー（SwingConsent）が正。自分と子どもの分を読む
  useFocusEffect(
    useCallback(() => {
      if (role !== 'member') return;
      let alive = true;
      const ids = [undefined, ...(me?.children ?? []).map((c) => c.id)];
      Promise.all(ids.map((mid) => api.getConsent(mid)))
        .then((rs) => {
          if (!alive) return;
          setConsents(Object.fromEntries(rs.map((r) => [r.consent.memberId, r.consent])));
          setConsentError(false);
        })
        .catch(() => alive && setConsentError(true));
      return () => {
        alive = false;
      };
    }, [api, me, role]),
  );

  const putConsent = async (memberId: string, patch: Omit<PutConsentRequest, 'memberId'>) => {
    try {
      const r = await api.putConsent({ memberId, ...patch });
      setConsents((c) => ({ ...c, [r.consent.memberId]: r.consent }));
      if (r.revokedShares) notify(fmt(missing.consent.revokedShares, { count: r.revokedShares }));
    } catch (e) {
      notify(apiErrorText(e));
    }
  };

  useFocusEffect(
    useCallback(() => {
      storageSummary().then(setSummary);
    }, []),
  );

  const self = me ? consents[me.user.id] : undefined;
  const kind =
    role === 'guest'
      ? s16.account.kinds.guest
      : role === 'staff'
        ? s16.account.kinds.staff
        : app.isGuardian
          ? s16.account.kinds.guardian
          : s16.account.kinds.member;

  const deleteLocal = async () => {
    if (!(await confirmAsync(s16.data.deleteLocal, s16.data.deleteLocalConfirm, common.delete, true))) return;
    await deleteAllLocal();
    app.bumpData();
    setSummary(await storageSummary());
    notify(s16.data.deleted);
  };
  const deleteServer = async (): Promise<boolean> => {
    try {
      await api.deleteMyData();
      return true;
    } catch (e) {
      notify(`${s16.data.deleteFailed}\n${apiErrorText(e)}`);
      return false;
    }
  };
  const deleteShared = async () => {
    if (!(await confirmAsync(s16.data.deleteShared, s16.data.deleteSharedConfirm, common.delete, true))) return;
    setBusy('shared');
    if (await deleteServer()) notify(s16.data.deleted);
    setBusy(null);
  };
  const deleteAll = async () => {
    if (!(await confirmAsync(s16.data.deleteAll, s16.data.deleteAllConfirm, common.delete, true))) return;
    setBusy('all');
    if (token && !app.readOnly) await deleteServer();
    await deleteAllLocal();
    app.bumpData();
    setSummary(await storageSummary());
    setBusy(null);
    notify(s16.data.deleted);
  };

  const setChild = async (id: string, name: string, patch: Omit<PutConsentRequest, 'memberId'>) => {
    if (patch.guardianConsent === false) {
      const ok = await confirmAsync(
        fmt(s16.child.revokeConfirmTitle, { child: name }),
        fmt(s16.child.revokeConfirmBody, { child: name }),
        common.ok,
        true,
      );
      if (!ok) return;
    }
    // 同意するときは規約の版も記録する
    await putConsent(id, patch.guardianConsent ? { ...patch, termsVersion: TERMS_VERSION } : patch);
  };

  return (
    <Screen>
      <Card>
        <H2>{s16.account.heading}</H2>
        <Body>{fmt(s16.account.loggedInAs, { name: me?.user.name ?? '—', kind })}</Body>
        {role === 'guest' ? (
          <Button title={s16.account.login} onPress={() => router.push('/welcome')} />
        ) : (
          <Button kind="secondary" title={s16.account.logout} onPress={() => app.signOut()} />
        )}
      </Card>

      <Card>
        <H2>{s16.consent.heading}</H2>
        {settings.terms ? (
          <Meta>{fmt(s16.consent.termsAgreed, { version: settings.terms.version, date: formatDateTime(settings.terms.at) })}</Meta>
        ) : null}
        <Button kind="link" title={s16.other.disclaimers} onPress={() => router.push('/legal')} />
        {role === 'member' && me ? (
          <>
            {consentError ? <Notice tone="warn">{missing.consent.loadFailed}</Notice> : null}
            {app.readOnly ? (
              <Notice>{juniorSelf.consent}</Notice>
            ) : self ? (
              <>
                <ToggleRow
                  label={s16.consent.receiveFromCoach}
                  note={consent.receive.body}
                  value={self.receiveFromCoach}
                  disabled={self.minor}
                  onChange={(v) => putConsent(self.memberId, { receiveFromCoach: v })}
                />
                <ToggleRow
                  label={s16.consent.includeStills}
                  note={s16.consent.includeStillsNote}
                  value={self.shareStills}
                  disabled={self.minor}
                  onChange={(v) => putConsent(self.memberId, { shareStills: v })}
                />
              </>
            ) : null}
          </>
        ) : null}
      </Card>

      {app.isGuardian ? (
        <Card>
          <H2>{s16.child.heading}</H2>
          <Meta>{consent.guardian.title}</Meta>
          {consent.guardian.body.map((t) => (
            <Text key={t} style={[typography.bodySmall, { color: colors.ink }]}>
              ・{t}
            </Text>
          ))}
          {(me?.children ?? []).map((c) => {
            const cc = consents[c.id];
            const agreed = !!cc?.guardianConsent;
            return (
              <View key={c.id} style={{ gap: spacing.xs, borderTopWidth: 1, borderTopColor: colors.divider, paddingTop: spacing.sm }}>
                <Text style={[typography.subheading, { color: colors.ink }]}>{fmt(common.childSuffix, { name: c.name })}</Text>
                <ToggleRow
                  label={fmt(s16.child.use, { child: c.name })}
                  value={agreed}
                  disabled={!cc}
                  onChange={(v) => setChild(c.id, c.name, { guardianConsent: v })}
                />
                <ToggleRow
                  label={s16.child.receive}
                  value={!!cc?.receiveFromCoach}
                  disabled={!agreed}
                  onChange={(v) => setChild(c.id, c.name, { receiveFromCoach: v })}
                />
                <ToggleRow
                  label={s16.child.stills}
                  note={consent.stills.body}
                  value={!!cc?.shareStills}
                  disabled={!agreed}
                  onChange={(v) => setChild(c.id, c.name, { shareStills: v })}
                />
              </View>
            );
          })}
        </Card>
      ) : null}

      <Card>
        <H2>{s16.notifications.heading}</H2>
        {role === 'staff' ? (
          <ToggleRow label={s16.notifications.coachPush} value={settings.coachPush} onChange={(v) => updateSettings({ coachPush: v })} />
        ) : (
          <Meta>{s16.notifications.lineNote}</Meta>
        )}
      </Card>

      <Card>
        <H2>{s16.data.heading}</H2>
        <Body>{fmt(s16.data.localSummary, { count: summary.count, size: formatBytes(summary.bytes) })}</Body>
        <Meta>{s16.data.retention}</Meta>
        {app.readOnly ? <Meta>{juniorSelf.deleteLocal}</Meta> : null}
        <Button kind="secondary" title={s16.data.deleteLocal} onPress={deleteLocal} />
        {app.readOnly ? (
          // 18歳未満の本人：サーバーのデータ削除は保護者のアカウントから（サーバーも 403 junior_read_only）
          <Notice>{juniorSelf.deleteShared}</Notice>
        ) : (
          <>
            {token ? <Button kind="secondary" title={s16.data.deleteShared} onPress={deleteShared} busy={busy === 'shared'} /> : null}
            <Button kind="danger" title={s16.data.deleteAll} onPress={deleteAll} busy={busy === 'all'} />
          </>
        )}
        <Meta>{s16.data.withdrawNote}</Meta>
      </Card>

      <View style={{ gap: spacing.sm }}>
        <NavRow title={s16.other.guide} onPress={() => router.push('/guide')} />
        <NavRow title={s16.other.disclaimers} onPress={() => router.push('/legal')} />
        <NavRow title={s16.other.contact} onPress={() => Linking.openURL('https://line.me/')} />
        <NavRow title={s16.other.licenses} onPress={() => router.push('/legal')} />
      </View>
      <Notice>{fmt(s16.other.version, { app: Constants.expoConfig?.version ?? '', rules: defaultRules.version })}</Notice>
    </Screen>
  );
}
