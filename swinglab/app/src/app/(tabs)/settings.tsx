/** S16 設定・同意・データ削除 */
import Constants from 'expo-constants';
import { router, useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { Linking, Text, View } from 'react-native';

import { defaultRules } from '@/analysis/defaultRules';
import { confirmAsync, notify } from '@/components/confirm';
import { Body, Button, Card, H2, Meta, NavRow, Notice, Screen, ToggleRow } from '@/components/ui';
import { common, consent, fmt, s16 } from '@/copy/ja';
import { missing } from '@/copy/missing';
import { apiErrorText } from '@/lib/apiErrors';
import { formatBytes, formatDateTime } from '@/lib/format';
import { useApp } from '@/state/app';
import { deleteAllLocal, storageSummary } from '@/storage/analyses';
import { DEFAULT_CHILD_CONSENT, type ChildConsent } from '@/storage/settings';
import { colors, spacing, typography } from '@/theme';

export default function Settings() {
  const app = useApp();
  const { settings, updateSettings, me, role, api, token } = app;
  const [summary, setSummary] = useState({ count: 0, bytes: 0 });
  const [busy, setBusy] = useState<string | null>(null);

  useFocusEffect(
    useCallback(() => {
      storageSummary().then(setSummary);
    }, [app.dataVersion]),
  );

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
    if (token) await deleteServer();
    await deleteAllLocal();
    app.bumpData();
    setBusy(null);
    notify(s16.data.deleted);
  };

  const setChild = async (id: string, name: string, patch: Partial<ChildConsent>) => {
    const cur = settings.children[id] ?? DEFAULT_CHILD_CONSENT;
    if (patch.use === false && cur.use) {
      const ok = await confirmAsync(
        fmt(s16.child.revokeConfirmTitle, { child: name }),
        fmt(s16.child.revokeConfirmBody, { child: name }),
        common.ok,
        true,
      );
      if (!ok) return;
      // その子の共有をすべて取り消す
      try {
        const res = await api.listShares('all', 'all');
        for (const s of res.shares.filter((x) => x.memberId === id)) await api.deleteShare(s.id);
      } catch (e) {
        notify(apiErrorText(e));
      }
    }
    await updateSettings({ children: { ...settings.children, [id]: { ...cur, ...patch } } });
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
        {role !== 'staff' ? (
          <>
            <ToggleRow label={s16.consent.shareFeature} note={consent.share.body} value={settings.shareFeature} onChange={(v) => updateSettings({ shareFeature: v })} />
            <ToggleRow label={s16.consent.receiveFromCoach} note={consent.receive.body} value={settings.receiveFromCoach} onChange={(v) => updateSettings({ receiveFromCoach: v })} />
            <ToggleRow label={s16.consent.includeStills} note={s16.consent.includeStillsNote} value={settings.includeStills} onChange={(v) => updateSettings({ includeStills: v })} />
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
            const cc = settings.children[c.id] ?? DEFAULT_CHILD_CONSENT;
            return (
              <View key={c.id} style={{ gap: spacing.xs, borderTopWidth: 1, borderTopColor: colors.divider, paddingTop: spacing.sm }}>
                <Text style={[typography.subheading, { color: colors.ink }]}>{fmt(common.childSuffix, { name: c.name })}</Text>
                <ToggleRow label={fmt(s16.child.use, { child: c.name })} value={cc.use} onChange={(v) => setChild(c.id, c.name, { use: v })} />
                <ToggleRow label={s16.child.receive} value={cc.receive} disabled={!cc.use} onChange={(v) => setChild(c.id, c.name, { receive: v })} />
                <ToggleRow label={s16.child.stills} value={cc.stills} disabled={!cc.use} onChange={(v) => setChild(c.id, c.name, { stills: v })} />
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
        <Button kind="secondary" title={s16.data.deleteLocal} onPress={deleteLocal} />
        {token ? <Button kind="secondary" title={s16.data.deleteShared} onPress={deleteShared} busy={busy === 'shared'} /> : null}
        <Button kind="danger" title={s16.data.deleteAll} onPress={deleteAll} busy={busy === 'all'} />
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
