/**
 * S27 ラリーの共有（会員→コーチ／コーチ→会員）。宛先・権限・同意はスイング解析の共有（S13）と同じ規則。
 * 送るもの：まとめの数値・球ごとの記録・コートの形（どれも必須）、静止画（任意・既定オフ・最大6枚、相手が写る）。
 * 静止画には、その時刻の HUD（上の帯・軌跡・バウンドの輪・下の帯）を焼き込む（components/rallyStillBake.tsx）。
 * 動画・音声・骨格の時系列・ボールの全軌道・画面の座標は送らない（lib/rallyView.ts の rallySharePayload）。
 */
import { router, Stack, useLocalSearchParams } from 'expo-router';
import { useEffect, useMemo, useState } from 'react';
import { Image, Pressable, Text, TextInput, View } from 'react-native';

import { ApiError } from '@/api/client';
import type { Consent, CreateRallyShareRequest, StillUpload } from '@/api/types';
import { notify } from '@/components/confirm';
import { RallyStillBaker, stillHeight } from '@/components/rallyStillBake';
import { Body, Button, Card, H2, Loading, Meta, Notice, Screen, ToggleRow } from '@/components/ui';
import { WriteBlockedNote } from '@/components/writeBlock';
import { common, fmt, rally as copy, s13, s16 } from '@/copy/ja';
import { missing } from '@/copy/missing';
import { apiErrorText } from '@/lib/apiErrors';
import { rallyShareAllowed } from '@/lib/features';
import { clock, rallySharePayload } from '@/lib/rallyView';
import { childLinkStatus } from '@/lib/permissions';
import { MAX_NOTE, MAX_STILLS } from '@/lib/share';
import { useApp } from '@/state/app';
import { useRally } from '@/state/useRally';
import { newId, pushOutbox } from '@/storage/analyses';
import { fileExists } from '@/storage/kv';
import { addShareToRally } from '@/storage/rally';
import { colors, radius, spacing, typography } from '@/theme';
import { RallyGate } from '@/components/rallyGate';

type Target = { kind: 'coach'; id: string; name: string } | { kind: 'facility' };

export default function RallyShare() {
  return (
    <RallyGate>
      <RallyShareScreen />
    </RallyGate>
  );
}

function RallyShareScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { record, loading } = useRally(id);
  const app = useApp();
  const { api, me, role, token } = app;
  const [consent, setConsent] = useState<Consent | null>(null);
  const [consentLoaded, setConsentLoaded] = useState(false);
  const [picked, setTarget] = useState<Target | null>(null);
  // 相手が写るため、静止画は既定オフ（rally-spec S27・CEO 決定）
  const [includeStills, setIncludeStills] = useState(false);
  const [stills, setStills] = useState<StillUpload[] | null>(null);
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const subject = record?.subject;
  const memberId =
    subject?.kind === 'self' ? (me?.user.kind === 'member' ? me.user.id : undefined) : subject?.kind === 'child' || subject?.kind === 'member' ? subject.memberId : undefined;
  const name = subject?.kind === 'child' || subject?.kind === 'member' ? subject.name : '';
  const hasVideo = fileExists(record?.video.localUri);

  useEffect(() => {
    if (role !== 'member' || !memberId || !me) return;
    let alive = true;
    api
      .getConsent(memberId === me.user.id ? undefined : memberId)
      .then((r) => alive && setConsent(r.consent))
      .catch(() => undefined)
      .finally(() => alive && setConsentLoaded(true));
    return () => {
      alive = false;
    };
  }, [api, me, memberId, role]);

  const stillTimes = useMemo(() => (record ? record.stillCandidates.slice(0, MAX_STILLS).map((c) => c.t) : []), [record]);

  if (loading || !record) return <Loading />;
  const title = role === 'staff' ? copy.s27.titleCoach : copy.s27.titleMember;
  const wrap = (body: React.ReactNode) => (
    <>
      <Stack.Screen options={{ title }} />
      <Screen>{body}</Screen>
    </>
  );

  // 試験中（lib/features.ts）：会員→コーチは止め、スタッフ→会員は staffSend のときだけ
  if (!rallyShareAllowed(role)) return wrap(<Notice>{copy.trial.sendOff}</Notice>);
  if (token && app.writeBlock) return wrap(app.writeBlock === 'junior' ? <Notice>{copy.s27.juniorSelf}</Notice> : <WriteBlockedNote block={app.writeBlock} action="share" />);
  if (!token) {
    return wrap(
      <>
        <Notice tone="warn">{s13.errors.needLogin}</Notice>
        <Button title={s16.account.login} onPress={() => router.push('/welcome')} />
      </>,
    );
  }
  const link = role === 'member' ? childLinkStatus(subject, me?.children) : 'linked';
  if (link === 'pending') return app.meStatus === 'error' ? wrap(<Button kind="secondary" title={common.retry} onPress={() => void app.refreshMe()} />) : <Loading label={common.loading} />;
  if (link === 'not_linked') return wrap(<Notice tone="warn">{missing.childNotLinked.share}</Notice>);
  if (!memberId) return wrap(<Notice tone="warn">{missing.s13.noMember}</Notice>);
  if (role === 'member' && !consentLoaded) return <Loading />;

  const coaches = [...(me?.coaches ?? [])].sort((a, b) => Number(!!b.inCharge) - Number(!!a.inCharge));
  const firstCoach = coaches.find((c) => c.inCharge);
  const target: Target | null = picked ?? (role === 'member' ? (firstCoach ? { kind: 'coach', id: firstCoach.id, name: firstCoach.name } : { kind: 'facility' }) : null);
  const blocked = role === 'member' && consent && !consent.canShare;
  const stillsAllowed = role === 'staff' ? true : consent ? consent.shareStills : false;
  const preparing = includeStills && stills === null;
  const candidates = record.stillCandidates.slice(0, MAX_STILLS);

  const send = async () => {
    setError(null);
    setBusy(true);
    const body: CreateRallyShareRequest = {
      kind: 'rally',
      memberId,
      ...(role === 'member' && target?.kind === 'coach' ? { coachId: target.id } : {}),
      hand: record.hand,
      recordedAt: record.recordedAt,
      rally: rallySharePayload(record),
      stills: includeStills && stillsAllowed ? (stills ?? []) : [],
      ...(note.trim() ? { note: note.trim().slice(0, MAX_NOTE) } : {}),
    };
    try {
      const res = await api.createShare(body);
      await addShareToRally(record.id, { id: res.id, at: new Date().toISOString(), toName: role === 'staff' ? name : target?.kind === 'coach' ? target.name : missing.s13.toFacility });
      app.bumpData();
      notify(copy.s27.sent);
      router.replace({ pathname: '/thread/[id]', params: { id: res.id } });
    } catch (e) {
      if (e instanceof ApiError && e.code === 'network') {
        await pushOutbox({ id: newId(), recordId: record.id, createdAt: new Date().toISOString(), body, kind: 'rally' });
        notify(s13.errors.queued);
        router.back();
        return;
      }
      if (e instanceof ApiError && e.code === 'consent_required') {
        if (e.status === 400) {
          setIncludeStills(false);
          setError(missing.consent.stillsNotAllowed);
        } else setError(role === 'staff' ? s13.errors.receiveOff : missing.consent.required);
        return;
      }
      if (e instanceof ApiError && e.code === 'invalid_coach') {
        setError(s13.errors.coachInactive);
        void app.refreshMe();
      } else setError(apiErrorText(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <Stack.Screen options={{ title }} />
      <Screen footer={<Button title={busy ? missing.s13.sending : copy.s27.send} onPress={send} busy={busy} disabled={!!blocked || preparing || (role === 'member' && !target)} />}>
        {role === 'staff' && name ? <Body>{fmt(s13.coachRecipient, { name })}</Body> : null}
        {blocked ? <Notice tone="warn">{consent?.minor ? fmt(missing.consent.minorNeedsGuardian, { child: name || me?.user.name || '' }) : missing.consent.required}</Notice> : null}

        {role === 'member' ? (
          <Card>
            <H2>{s13.toHeading}</H2>
            {coaches.length ? <Meta>{s13.myCoachesFirst}</Meta> : <Meta>{missing.s13.noCoaches}</Meta>}
            {coaches.map((c) => (
              <Choice key={c.id} on={target?.kind === 'coach' && target.id === c.id} label={c.name} onPress={() => setTarget({ kind: 'coach', id: c.id, name: c.name })} />
            ))}
            <Choice on={target?.kind === 'facility'} label={missing.s13.toFacility} onPress={() => setTarget({ kind: 'facility' })} />
          </Card>
        ) : null}

        <Card>
          <H2>{copy.s27.whatHeading}</H2>
          <Body>{`・${copy.s27.items.summary}`}</Body>
          <Body>{`・${copy.s27.items.shots}`}</Body>
          <Body>{`・${copy.s27.items.court}`}</Body>
          <ToggleRow
            label={copy.s27.items.stills}
            note={copy.s27.stillsDefaultOff.replace('{max}', String(MAX_STILLS))}
            value={includeStills && stillsAllowed}
            disabled={!stillsAllowed || !hasVideo || candidates.length === 0}
            onChange={setIncludeStills}
          />
          {candidates.length === 0 ? <Meta>{copy.s27.stillsNone}</Meta> : null}
          {!stillsAllowed ? <Meta>{subject?.kind === 'child' ? copy.s27.stillsChild : s13.stillsNeedConsent}</Meta> : null}
          {includeStills && stillsAllowed ? (
            <>
              <Notice tone="warn">{copy.s27.stillsOthers}</Notice>
              <Meta>{copy.s27.stillsHud}</Meta>
              {preparing ? (
                <Meta>{missing.s13.preparingStills}</Meta>
              ) : (
                <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm }}>
                  {(stills ?? []).map((s) => (
                    <View key={s.t} style={{ alignItems: 'center', gap: 2 }}>
                      <Image
                        source={{ uri: `data:image/jpeg;base64,${s.jpegBase64}` }}
                        resizeMode="contain"
                        style={{ width: 96, height: Math.round((96 * stillHeight(record)) / 390), borderRadius: radius.sm, backgroundColor: colors.videoBg }}
                      />
                      <Text style={[typography.caption, { color: colors.ink2 }]}>{clock(s.t)}</Text>
                    </View>
                  ))}
                </View>
              )}
            </>
          ) : null}
          <Notice>{copy.s27.noVideo}</Notice>
        </Card>
        {includeStills && stillsAllowed && stills === null ? <RallyStillBaker record={record} times={stillTimes} onDone={setStills} /> : null}

        <Card>
          <H2>{copy.s27.message}</H2>
          <TextInput
            value={note}
            onChangeText={(v) => setNote(v.slice(0, MAX_NOTE))}
            placeholder={copy.s27.messagePlaceholder}
            placeholderTextColor={colors.inkMuted}
            multiline
            accessibilityLabel={copy.s27.message}
            style={[typography.body, { color: colors.ink, minHeight: 88, borderWidth: 1, borderColor: colors.border, borderRadius: radius.md, padding: spacing.md, textAlignVertical: 'top' }]}
          />
          <Meta>{`${fmt(s13.messageMax, { max: MAX_NOTE })}（${note.length}）`}</Meta>
        </Card>
        {error ? <Notice tone="alert">{error}</Notice> : null}
      </Screen>
    </>
  );
}

function Choice({ on, label, onPress }: { on: boolean; label: string; onPress: () => void }) {
  return (
    <Pressable
      accessibilityRole="radio"
      accessibilityState={{ selected: on }}
      onPress={onPress}
      style={{
        minHeight: 48,
        flexDirection: 'row',
        alignItems: 'center',
        gap: spacing.md,
        paddingHorizontal: spacing.md,
        borderRadius: radius.md,
        borderWidth: on ? 2 : 1,
        borderColor: on ? colors.primary : colors.border,
        backgroundColor: on ? colors.primaryTint : colors.surface,
      }}
    >
      <View style={{ width: 20, height: 20, borderRadius: 10, borderWidth: 2, borderColor: on ? colors.primary : colors.inkMuted, alignItems: 'center', justifyContent: 'center' }}>
        {on ? <View style={{ width: 10, height: 10, borderRadius: 5, backgroundColor: colors.primary }} /> : null}
      </View>
      <Text style={[typography.body, { color: colors.ink, flex: 1 }]}>{label}</Text>
    </Pressable>
  );
}
