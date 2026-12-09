/**
 * S13 共有：会員→コーチ（担当が先頭・施設宛ても可）／コーチ→会員。
 * 送るのは骨格・数値と判定・静止画（最大6枚・同意があるときだけ）・ひとこと。動画と音声は送らない。
 * 同意（SwingConsent）が足りないときは、サーバーの consent_required を待たずに先に案内する。
 */
import { router, Stack, useLocalSearchParams } from 'expo-router';
import { useEffect, useState } from 'react';
import { Image, Pressable, Text, TextInput, View } from 'react-native';

import { ApiError } from '@/api/client';
import type { Consent, StillUpload } from '@/api/types';
import { notify } from '@/components/confirm';
import { Body, Button, Card, H2, Loading, Meta, Notice, Screen, ToggleRow } from '@/components/ui';
import { common, consent as consentCopy, fmt, s13, s16 } from '@/copy/ja';
import { missing } from '@/copy/missing';
import { apiErrorText } from '@/lib/apiErrors';
import { formatSec } from '@/lib/format';
import { childLinkStatus } from '@/lib/permissions';
import { confidenceTier } from '@/lib/present';
import { buildShareRequest, MAX_NOTE, MAX_STILLS, stillCandidates } from '@/lib/share';
import { useApp } from '@/state/app';
import { WriteBlockedNote } from '@/components/writeBlock';
import { makeStills } from '@/state/stills';
import { useRecord } from '@/state/useRecord';
import { addShareToRecord, newId, pushOutbox } from '@/storage/analyses';
import { fileExists } from '@/storage/kv';
import { colors, radius, spacing, typography } from '@/theme';

/** 送り先：コーチの ID、または施設宛て */
type Target = { kind: 'coach'; id: string; name: string } | { kind: 'facility' };

export default function Share() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { record, loading } = useRecord(id);
  const app = useApp();
  const { api, me, role, token } = app;

  const [consent, setConsent] = useState<Consent | null>(null);
  const [consentLoaded, setConsentLoaded] = useState(false);
  const [picked, setTarget] = useState<Target | null>(null);
  const [includeStills, setIncludeStills] = useState(false);
  const [stills, setStills] = useState<StillUpload[] | null>(null);
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [consentProblem, setConsentProblem] = useState<string | null>(null);

  const subject = record?.subject;
  const memberId =
    subject?.kind === 'self' ? (me?.user.kind === 'member' ? me.user.id : undefined) : subject?.kind === 'child' || subject?.kind === 'member' ? subject.memberId : undefined;
  const childName = subject?.kind === 'child' ? subject.name : subject?.kind === 'member' ? subject.name : '';
  const hasVideo = fileExists(record?.videoUri);

  // 会員：同意を先に読む（コーチは会員の同意を読めないので、送ったときのサーバーの返事で案内する）
  useEffect(() => {
    if (role !== 'member' || !memberId || !me) return;
    let alive = true;
    api
      .getConsent(memberId === me.user.id ? undefined : memberId)
      .then((r) => {
        if (!alive) return;
        setConsent(r.consent);
        setIncludeStills(r.consent.shareStills && hasVideo);
      })
      .catch(() => undefined)
      .finally(() => alive && setConsentLoaded(true));
    return () => {
      alive = false;
    };
  }, [api, me, memberId, role, hasVideo]);

  // 送り先の初期値：担当クラスのコーチ → 施設宛て
  const coaches = [...(me?.coaches ?? [])].sort((a, b) => Number(!!b.inCharge) - Number(!!a.inCharge));
  const firstCoach = coaches.find((c) => c.inCharge);
  const target: Target | null =
    picked ?? (role === 'member' ? (firstCoach ? { kind: 'coach', id: firstCoach.id, name: firstCoach.name } : { kind: 'facility' }) : null);

  // 静止画をつくる（オンにしたときだけ）
  useEffect(() => {
    if (!includeStills || stills || !record) return;
    let alive = true;
    makeStills(record.videoUri, record.trim.start, stillCandidates(record.result, MAX_STILLS)).then((s) => alive && setStills(s));
    return () => {
      alive = false;
    };
  }, [includeStills, record, stills]);

  if (loading || !record) return <Loading />;
  const preparing = includeStills && stills === null;
  const title = role === 'staff' ? s13.titleCoach : s13.titleMember;

  // 18歳未満の本人・担当クラスのないスタッフは共有できない（サーバーも 403）
  if (token && app.writeBlock) {
    return (
      <>
        <Stack.Screen options={{ title }} />
        <Screen>
          <WriteBlockedNote block={app.writeBlock} action="share" />
        </Screen>
      </>
    );
  }

  if (!token) {
    return (
      <>
        <Stack.Screen options={{ title }} />
        <Screen>
          <Notice tone="warn">{s13.errors.needLogin}</Notice>
          <Button title={s16.account.login} onPress={() => router.push('/welcome')} />
        </Screen>
      </>
    );
  }
  // 18歳以上になった子（/me の children に出ない）の分は、保護者からは送らない（CEO 決定 S8）。
  // children をまだ取れていないときは決めつけない：取得中は読み込み中、失敗なら読み直しの案内（送信ボタンは出さない）
  const link = role === 'member' ? childLinkStatus(subject, me?.children) : 'linked';
  if (link === 'pending') {
    return (
      <>
        <Stack.Screen options={{ title }} />
        {app.meStatus === 'error' ? (
          <Screen>
            <Notice tone="warn">{common.networkError}</Notice>
            <Button kind="secondary" title={common.retry} onPress={() => void app.refreshMe()} />
          </Screen>
        ) : (
          <Loading label={common.loading} />
        )}
      </>
    );
  }
  if (link === 'not_linked') {
    return (
      <>
        <Stack.Screen options={{ title }} />
        <Screen>
          <Notice tone="warn">{missing.childNotLinked.share}</Notice>
        </Screen>
      </>
    );
  }
  if (!memberId) {
    return (
      <>
        <Stack.Screen options={{ title }} />
        <Screen>
          <Notice tone="warn">{missing.s13.noMember}</Notice>
        </Screen>
      </>
    );
  }
  if (role === 'member' && !consentLoaded) return <Loading />;

  // 会員側：同意が足りないと送れない（未成年は保護者の同意）
  const blocked = role === 'member' && consent && !consent.canShare;
  const blockedText = consent?.minor ? fmt(missing.consent.minorNeedsGuardian, { child: childName || me?.user.name || '' }) : missing.consent.required;
  const stillsAllowed = role === 'staff' ? true : consent ? consent.shareStills : true;
  const low = ['low', 'none'].includes(confidenceTier(record.result));

  const send = async () => {
    setError(null);
    setConsentProblem(null);
    setBusy(true);
    let body;
    try {
      body = buildShareRequest(record, {
        memberId,
        coachId: role === 'member' && target?.kind === 'coach' ? target.id : undefined,
        stills: includeStills && stillsAllowed ? (stills ?? []) : [],
        note,
      });
    } catch {
      setBusy(false);
      setError(missing.s13.tooLarge);
      return;
    }
    try {
      const res = await api.createShare(body);
      await addShareToRecord(record.id, {
        id: res.id,
        at: new Date().toISOString(),
        toName: role === 'staff' ? childName : target?.kind === 'coach' ? target.name : missing.s13.toFacility,
      });
      app.bumpData();
      notify(s13.sent);
      router.replace({ pathname: '/thread/[id]', params: { id: res.id } });
    } catch (e) {
      if (e instanceof ApiError && e.code === 'network') {
        await pushOutbox({ id: newId(), recordId: record.id, createdAt: new Date().toISOString(), body });
        notify(s13.errors.queued);
        router.back();
        return;
      }
      if (e instanceof ApiError && e.code === 'consent_required') {
        // 400＝静止画の同意がない、403＝共有（受け取り・保護者の同意）がない
        if (e.status === 400) {
          setIncludeStills(false);
          setConsentProblem(missing.consent.stillsNotAllowed);
        } else if (role === 'staff') {
          setConsentProblem(s13.errors.receiveOff);
        } else {
          setConsentProblem(consent?.minor ? blockedText : missing.consent.required);
        }
        return;
      }
      if (e instanceof ApiError && e.code === 'invalid_coach') {
        // 送り先のコーチが範囲外になった（担当の変更など）：/me を読み直して、選び直してもらう
        setError(s13.errors.coachInactive);
        void app.refreshMe();
      } else setError(apiErrorText(e)); // 403 not_coach・junior_read_only はサーバーの message をそのまま
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <Stack.Screen options={{ title }} />
      <Screen
        footer={
          <Button title={busy ? missing.s13.sending : s13.send} onPress={send} busy={busy} disabled={!!blocked || preparing || (role === 'member' && !target)} />
        }
      >
        {subject?.kind === 'child' ? <Notice>{fmt(s13.asGuardian, { child: subject.name })}</Notice> : null}
        {role === 'staff' && childName ? <Body>{fmt(s13.coachRecipient, { name: childName })}</Body> : null}

        {blocked || consentProblem ? (
          <Card accent={colors.primary}>
            <Text style={[typography.subheading, { color: colors.ink }]}>{consentCopy.share.title}</Text>
            <Body>{consentProblem ?? blockedText}</Body>
            {role === 'member' ? <Button kind="secondary" title={missing.consent.toSettings} onPress={() => router.push('/settings')} /> : null}
          </Card>
        ) : null}

        {role === 'member' ? (
          <Card>
            <H2>{s13.toHeading}</H2>
            {coaches.length ? <Meta>{s13.myCoachesFirst}</Meta> : <Meta>{missing.s13.noCoaches}</Meta>}
            {coaches.map((c) => (
              <Choice
                key={c.id}
                on={target?.kind === 'coach' && target.id === c.id}
                label={c.name}
                onPress={() => setTarget({ kind: 'coach', id: c.id, name: c.name })}
              />
            ))}
            <Choice on={target?.kind === 'facility'} label={missing.s13.toFacility} onPress={() => setTarget({ kind: 'facility' })} />
          </Card>
        ) : null}

        <Card>
          <H2>{s13.whatHeading}</H2>
          <Body>・{s13.items.pose}</Body>
          <Body>・{s13.items.results}</Body>
          <ToggleRow
            label={s13.items.stills}
            note={consentCopy.stills.body}
            value={includeStills && stillsAllowed}
            disabled={!stillsAllowed || !hasVideo}
            onChange={setIncludeStills}
          />
          {!stillsAllowed ? <Meta>{s13.stillsNeedConsent}</Meta> : null}
          {includeStills && stillsAllowed ? (
            preparing ? (
              <Meta>{missing.s13.preparingStills}</Meta>
            ) : (
              <>
                <Meta>{fmt(s13.stillsCount, { count: stills?.length ?? 0 })}</Meta>
                <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm }}>
                  {(stills ?? []).map((s) => (
                    <View key={s.t} style={{ alignItems: 'center', gap: 2 }}>
                      <Image
                        source={{ uri: `data:image/jpeg;base64,${s.jpegBase64}` }}
                        style={{ width: 72, height: 96, borderRadius: radius.sm, backgroundColor: colors.videoBg }}
                        accessibilityLabel={fmt(missing.s13.stillTitle, { time: `${formatSec(s.t)}` })}
                      />
                      <Text style={[typography.caption, { color: colors.ink2 }]}>{formatSec(s.t)}</Text>
                    </View>
                  ))}
                </View>
              </>
            )
          ) : null}
          <Notice>{s13.noVideo}</Notice>
        </Card>

        <Card>
          <H2>{s13.messageLabel}</H2>
          <TextInput
            value={note}
            onChangeText={(v) => setNote(v.slice(0, MAX_NOTE))}
            placeholder={s13.messagePlaceholder}
            placeholderTextColor={colors.inkMuted}
            multiline
            accessibilityLabel={s13.messageLabel}
            style={[
              typography.body,
              { color: colors.ink, minHeight: 88, borderWidth: 1, borderColor: colors.border, borderRadius: radius.md, padding: spacing.md, textAlignVertical: 'top' },
            ]}
          />
          <Meta>{`${fmt(s13.messageMax, { max: MAX_NOTE })}（${note.length}）`}</Meta>
        </Card>

        {low ? <Notice tone="warn">{s13.lowConfidence}</Notice> : null}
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
      <View
        style={{
          width: 20,
          height: 20,
          borderRadius: 10,
          borderWidth: 2,
          borderColor: on ? colors.primary : colors.inkMuted,
          alignItems: 'center',
          justifyContent: 'center',
        }}
      >
        {on ? <View style={{ width: 10, height: 10, borderRadius: 5, backgroundColor: colors.primary }} /> : null}
      </View>
      <Text style={[typography.body, { color: colors.ink, flex: 1 }]}>{label}</Text>
    </Pressable>
  );
}
