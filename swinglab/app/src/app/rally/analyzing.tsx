/**
 * S22 ラリー解析中：①コートを探す → ②人とボールを追う（WebView、外部通信なし）→ ③打球とバウンド → ④数値（RN 側の analyzeRally）。
 * 中止すると途中のデータ（動画のコピー）は残さない。コートが自動で見つからないときだけ S23（四隅タップ）へ。
 */
import { router, Stack, useNavigation } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Platform, StyleSheet, Text, View } from 'react-native';

import { confirmAsync } from '@/components/confirm';
import { Body, Button, Card, H2, Meta, Notice, Screen } from '@/components/ui';
import { fmt, rally } from '@/copy/ja';
import { missing } from '@/copy/missing';
import { COURT_FAIL_HINT, type RallyOutcome } from '@/lib/rallyView';
import { PoseEstimator, type PoseEstimatorHandle, type PoseEstimatorStatus, type RallyProgress } from '@/pose/PoseEstimator';
import { useApp } from '@/state/app';
import { computeRally, looksLikeSwing, saveRallyResult } from '@/state/rallyFinish';
import { rallyDraft, rallyRun } from '@/state/rallyRun';
import { newId } from '@/storage/analyses';
import { deleteFileUri, importClip } from '@/storage/kv';
import { colors, radius, spacing, typography } from '@/theme';
import { RallyGate } from '@/components/rallyGate';

const c = rally.s22;
type Step = 'prepare' | 'court' | 'track' | 'events' | 'numbers';
const ORDER: Step[] = ['prepare', 'court', 'track', 'events', 'numbers'];
type Failure = Exclude<RallyOutcome, { ok: true }> | { ok: false; code: 'looksLikeSwing' | 'deviceLimit' | 'failed' };
type BeforeRemoveNav = { addListener: (ev: 'beforeRemove', cb: (e: { preventDefault: () => void }) => void) => () => void };

/** 撮り直し案内で開く S20 のチェック項目 */
const GUIDE_FOCUS: Record<string, string> = {
  cameraMovedTooMuch: 'fixed',
  ballNotTracked: 'light',
  noRally: 'wholeCourt',
  courtNotFound: 'wholeCourt',
  looksLikeSwing: 'wholeCourt',
};

export default function RallyAnalyzing() {
  return (
    <RallyGate>
      <RallyAnalyzingScreen />
    </RallyGate>
  );
}

function RallyAnalyzingScreen() {
  const { role, bumpData } = useApp();
  const draft = rallyDraft.get();
  const pose = useRef<PoseEstimatorHandle>(null);
  const [status, setStatus] = useState<PoseEstimatorStatus>('preparing');
  const [step, setStep] = useState<Step>('prepare');
  const [progress, setProgress] = useState<[number, number]>([0, 0]);
  const [courtFound, setCourtFound] = useState<boolean | null>(null);
  const [remaining, setRemaining] = useState<number | null>(null);
  const [failure, setFailure] = useState<Failure | null>(null);
  const wantsCorners = useRef(false);
  const started = useRef(false);
  const cancelled = useRef(false);
  const t0 = useRef(0);
  const navigation = useNavigation() as unknown as BeforeRemoveNav;
  const guard = useRef(true);
  const cancelRef = useRef<() => Promise<void>>(async () => undefined);

  const toCorners = useCallback(() => {
    guard.current = false;
    router.replace('/rally/corners');
  }, []);

  const run = useCallback(async () => {
    if (!draft || !pose.current) return;
    const id = newId();
    let clip: string | null = null;
    try {
      clip = await importClip(draft.videoUri, `rally-${id}`).catch(() => null);
      rallyRun.set({ id, draft, clipUri: clip, frames: null, manualCorners: null });
      setStep('court');
      t0.current = Date.now();
      const frames = await pose.current.estimateRally(clip ?? draft.videoUri, {
        fps: (draft.fps ?? 30) >= 50 ? 60 : 30,
        startTime: draft.range.start,
        endTime: draft.range.end,
      });
      if (cancelled.current) return;
      rallyRun.patch({ frames });
      setStep('events');
      await new Promise((r) => setTimeout(r, 30));
      const cur = rallyRun.get()!;
      if (wantsCorners.current) return toCorners();
      const { result, outcome } = computeRally(cur);
      setStep('numbers');
      if (!outcome.ok) {
        if (outcome.code === 'courtNotFound' && looksLikeSwing(cur)) setFailure({ ok: false, code: 'looksLikeSwing' });
        else setFailure(outcome);
        if (outcome.code !== 'courtNotFound') {
          deleteFileUri(clip);
          rallyRun.set(null);
        }
        guard.current = false;
        return;
      }
      const rec = await saveRallyResult(cur, result, role);
      rallyRun.set(null);
      rallyDraft.set(null);
      bumpData();
      guard.current = false;
      router.replace({ pathname: '/rally/[id]', params: { id: rec.id } });
    } catch (e) {
      deleteFileUri(clip);
      rallyRun.set(null);
      if (cancelled.current) return;
      guard.current = false;
      const msg = e instanceof Error ? e.message : '';
      setFailure({ ok: false, code: /memory|terminated|gone/i.test(msg) ? 'deviceLimit' : 'failed' });
    }
  }, [bumpData, draft, role, toCorners]);

  useEffect(() => {
    if (status === 'ready' && !started.current) {
      started.current = true;
      void run();
    }
  }, [status, run]);

  const cancel = async () => {
    const ok = await confirmAsync(c.cancelConfirmTitle, c.cancelConfirmBody, c.cancelConfirmOk, true);
    if (!ok) return;
    cancelled.current = true;
    pose.current?.cancel();
    deleteFileUri(rallyRun.get()?.clipUri);
    rallyRun.set(null);
    guard.current = false;
    router.back();
  };

  useEffect(() => {
    cancelRef.current = cancel;
  });
  useEffect(() => {
    const sub = navigation.addListener('beforeRemove', (e) => {
      if (!guard.current) return;
      e.preventDefault();
      void cancelRef.current();
    });
    return sub;
  }, [navigation]);

  const onRallyProgress = (p: RallyProgress) => {
    if (p.stage === 'court') {
      setStep('court');
      return;
    }
    setStep('track');
    if (p.court !== undefined && courtFound === null) setCourtFound(p.court !== null);
    setProgress([p.done, p.total]);
    if (p.done > 10) {
      const per = (Date.now() - t0.current) / p.done;
      setRemaining(Math.max(1, Math.round(((p.total - p.done) * per) / 60000)));
    }
  };

  const web = Platform.OS === 'web';
  const at = ORDER.indexOf(step);
  const pct = progress[1] ? progress[0] / progress[1] : 0;

  if (!draft) {
    return (
      <Screen>
        <Button title={rally.s21.title} onPress={() => router.replace('/rally/import')} />
      </Screen>
    );
  }

  return (
    <>
      <Stack.Screen options={{ title: c.title, headerBackVisible: false }} />
      {!web && !failure ? <PoseEstimator ref={pose} onStatus={setStatus} onRallyProgress={onRallyProgress} /> : null}
      <Screen footer={failure ? undefined : <Button kind="secondary" title={c.cancel} onPress={cancel} />}>
        {web ? <Notice tone="warn">{missing.s06.webOnly}</Notice> : null}
        {failure ? (
          <FailureCard failure={failure} onCorners={toCorners} />
        ) : (
          <Card>
            <StepLine on={at <= 1} done={at > 1} text={c.steps.court} />
            {courtFound ? (
              <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingLeft: 30 }}>
                <Meta>{c.courtFound}</Meta>
                <Button
                  kind="link"
                  title={c.courtWrong}
                  onPress={() => {
                    wantsCorners.current = true;
                  }}
                />
              </View>
            ) : null}
            <StepLine on={at === 2} done={at > 2} text={fmt(c.steps.track, { done: progress[0], total: progress[1] || '—' })} />
            {at === 2 ? (
              <View style={st.bar}>
                <View style={[st.barFill, { width: `${Math.round(pct * 100)}%` }]} />
              </View>
            ) : null}
            {remaining != null && at === 2 ? <Meta>{fmt(c.remaining, { min: remaining })}</Meta> : null}
            <StepLine on={at === 3} done={at > 3} text={c.steps.events} />
            <StepLine on={at === 4} done={false} text={c.steps.numbers} />
          </Card>
        )}
        <Notice>{c.offlineNote}</Notice>
        {!failure ? <Meta>{c.backgroundNote}</Meta> : null}
      </Screen>
    </>
  );
}

function FailureCard({ failure, onCorners }: { failure: Failure; onCorners: () => void }) {
  const e = c.errors[failure.code];
  const guide = () => router.replace({ pathname: '/rally/guide', params: { focus: GUIDE_FOCUS[failure.code] ?? '' } });
  return (
    <Card accent={colors.primary}>
      <H2>{e.title}</H2>
      <Body>{e.body}</Body>
      {failure.code === 'courtNotFound' ? <Meta>{COURT_FAIL_HINT[failure.reason]}</Meta> : null}
      {failure.code === 'courtNotFound' ? (
        <>
          <Button title={e.action} onPress={onCorners} />
          <Button kind="link" title={rally.s23.toGuide} onPress={guide} />
        </>
      ) : failure.code === 'looksLikeSwing' ? (
        <>
          <Button title={c.errors.looksLikeSwing.action} onPress={() => router.replace('/new/import')} />
          <Button kind="secondary" title={c.errors.courtNotFound.action} onPress={onCorners} />
          <Button kind="link" title={c.errors.looksLikeSwing.stay} onPress={guide} />
        </>
      ) : failure.code === 'deviceLimit' ? (
        <Button title={e.action} onPress={() => router.replace('/rally/import')} />
      ) : failure.code === 'failed' ? (
        <Button title={e.action} onPress={() => router.replace('/rally/analyzing')} />
      ) : (
        <Button title={e.action} onPress={guide} />
      )}
    </Card>
  );
}

function StepLine({ on, done, text }: { on: boolean; done: boolean; text: string }) {
  return (
    <View style={{ flexDirection: 'row', gap: spacing.sm, alignItems: 'center', minHeight: 32 }}>
      <Text style={[typography.subheading, { color: done ? colors.primary : on ? colors.ink : colors.inkMuted, width: 22 }]}>{done ? '✓' : on ? '●' : '○'}</Text>
      <Text style={[typography.body, { color: on || done ? colors.ink : colors.inkMuted, flex: 1 }]}>{text}</Text>
    </View>
  );
}

const st = StyleSheet.create({
  bar: { height: 12, borderRadius: radius.pill, backgroundColor: colors.surfaceSunken, overflow: 'hidden' },
  barFill: { height: 12, backgroundColor: colors.primary },
});
