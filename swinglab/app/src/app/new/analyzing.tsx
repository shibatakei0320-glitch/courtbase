/**
 * S06 解析中：端末内で骨格推定（WebView の MediaPipe）→ 指標 → 判定。通信は使わない。
 * 中止すると途中のデータ（動画のコピー）は残さない。信頼度不足・人物なしは結果を出さず撮り直し案内へ。
 */
import { router, Stack, useNavigation } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Platform, StyleSheet, Text, View } from 'react-native';

import { analyzeSwing, AnalysisError } from '@/analysis';
import { defaultRules } from '@/analysis/defaultRules';
import { confirmAsync } from '@/components/confirm';
import { Button, Card, Meta, Notice, Screen } from '@/components/ui';
import { fmt, s06 } from '@/copy/ja';
import { missing } from '@/copy/missing';
import { roundTrack } from '@/lib/track';
import { sampleFpsFor } from '@/lib/trim';
import { PoseEstimator, type PoseEstimatorHandle, type PoseEstimatorStatus } from '@/pose/PoseEstimator';
import { useApp } from '@/state/app';
import { newId, saveAnalysis } from '@/storage/analyses';
import { deleteFileUri, importClip } from '@/storage/kv';
import { updateRally } from '@/storage/rally';
import { colors, radius, spacing, typography } from '@/theme';

type Step = 'prepare' | 'pose' | 'metrics' | 'rules';

/** 戻る操作の確認に使う分だけの型（expo-router の useNavigation は画面ごとの型を持たない） */
type BeforeRemoveNav = { addListener: (ev: 'beforeRemove', cb: (e: { preventDefault: () => void }) => void) => () => void };

export default function Analyzing() {
  const { draft, role, bumpData, setDraft } = useApp();
  const pose = useRef<PoseEstimatorHandle>(null);
  const [status, setStatus] = useState<PoseEstimatorStatus>('preparing');
  const [step, setStep] = useState<Step>('prepare');
  const [progress, setProgress] = useState<[number, number]>([0, 0]);
  const [error, setError] = useState<string | null>(null);
  const [remaining, setRemaining] = useState<number | null>(null);
  const started = useRef(false);
  const cancelled = useRef(false);
  const clip = useRef<string | null>(null);
  const t0 = useRef(0);
  const [running, setRunning] = useState(true);
  // 戻る操作で離れるときは確認（解析が終わって結果へ移るときは止めない）
  const navigation = useNavigation() as unknown as BeforeRemoveNav;
  const guard = useRef(true);
  const cancelRef = useRef<() => Promise<void>>(async () => undefined);

  const run = useCallback(async () => {
    if (!draft?.conditions || !pose.current) return;
    const id = newId();
    try {
      clip.current = await importClip(draft.videoUri, id).catch(() => null);
      setStep('pose');
      t0.current = Date.now();
      const { track } = await pose.current.estimate(clip.current ?? draft.videoUri, {
        sampleFps: sampleFpsFor(draft.fpsChoice),
        startTime: draft.trim.start,
        endTime: draft.trim.end,
      });
      if (cancelled.current) return;
      setStep('metrics');
      await new Promise((r) => setTimeout(r, 50));
      const result = analyzeSwing(track, draft.conditions, defaultRules);
      setStep('rules');
      if (result.confidence.suppressed) {
        deleteFileUri(clip.current);
        guard.current = false;
        setRunning(false);
        router.replace({ pathname: '/new/retake', params: { notes: result.confidence.notes.join(',') } });
        return;
      }
      const now = new Date().toISOString();
      await saveAnalysis({
        id,
        createdAt: now,
        recordedAt: now,
        subject: draft.subject ?? { kind: 'self' },
        device: role === 'staff' ? 'coach' : role === 'guest' ? 'guest' : 'member',
        conditions: draft.conditions,
        counts: { alert: 0, caution: 0, ok: 0, unknown: 0 },
        confidenceLevel: result.confidence.level,
        shares: [],
        trim: draft.trim,
        videoUri: clip.current,
        autoImpactFrame: result.phases.impactFrame,
        result,
        track: roundTrack(track),
        ...(draft.fromRally ? { fromRally: draft.fromRally } : {}),
      });
      if (draft.fromRally) {
        const fr = draft.fromRally;
        await updateRally(fr.rallyId, (r) => ({ ...r, linkedSwingAnalyses: [...r.linkedSwingAnalyses.filter((l) => l.shotSeq !== fr.shotSeq), { shotSeq: fr.shotSeq, analysisId: id }] })).catch(() => null);
      }
      bumpData();
      setDraft(null);
      guard.current = false;
      setRunning(false);
      router.replace({ pathname: '/result/[id]', params: { id } });
    } catch (e) {
      deleteFileUri(clip.current);
      if (cancelled.current) return;
      guard.current = false;
      setRunning(false);
      if (e instanceof AnalysisError) {
        router.replace({ pathname: '/new/retake', params: { code: e.code } });
        return;
      }
      setError(missing.s06.failed);
    }
  }, [bumpData, draft, role, setDraft]);

  useEffect(() => {
    if (status === 'ready' && !started.current) {
      started.current = true;
      void run();
    }
  }, [status, run]);

  const cancel = async () => {
    const ok = await confirmAsync(s06.cancelConfirmTitle, s06.cancelConfirmBody, s06.cancelConfirmOk, true);
    if (!ok) return;
    cancelled.current = true;
    pose.current?.cancel();
    deleteFileUri(clip.current);
    guard.current = false;
    setRunning(false);
    router.back();
  };

  useEffect(() => {
    guard.current = running && !error;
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

  const onProgress = (done: number, total: number) => {
    setProgress([done, total]);
    if (done > 3) {
      const per = (Date.now() - t0.current) / done;
      setRemaining(Math.max(1, Math.round(((total - done) * per) / 1000)));
    }
  };

  const pct = progress[1] ? progress[0] / progress[1] : 0;
  const web = Platform.OS === 'web';

  return (
    <>
      <Stack.Screen options={{ title: s06.title, headerBackVisible: false }} />
      {!web && draft ? <PoseEstimator ref={pose} onStatus={(s) => setStatus(s)} onProgress={onProgress} /> : null}
      <Screen footer={<Button kind="secondary" title={s06.cancel} onPress={cancel} />}>
        {web ? <Notice tone="warn">{missing.s06.webOnly}</Notice> : null}
        {error || status === 'error' ? (
          <Card>
            <Notice tone="alert">{error ?? s06.errors.deviceLimit}</Notice>
            <Button title={s06.errors.shorten} onPress={() => router.replace('/new/import')} />
          </Card>
        ) : null}
        <Card>
          <StepLine on={step === 'prepare'} done={step !== 'prepare'} text={missing.s06.preparing} />
          <StepLine
            on={step === 'pose'}
            done={step === 'metrics' || step === 'rules'}
            text={fmt(s06.steps.pose, { done: progress[0], total: progress[1] || '—' })}
          />
          {step === 'pose' ? (
            <View style={st.bar}>
              <View style={[st.barFill, { width: `${Math.round(pct * 100)}%` }]} />
            </View>
          ) : null}
          {remaining != null && step === 'pose' ? <Meta>{fmt(s06.remaining, { sec: remaining })}</Meta> : null}
          <StepLine on={step === 'metrics'} done={step === 'rules'} text={s06.steps.metrics} />
          <StepLine on={step === 'rules'} done={false} text={s06.steps.rules} />
        </Card>
        <Notice>{s06.offlineNote}</Notice>
      </Screen>
    </>
  );
}

function StepLine({ on, done, text }: { on: boolean; done: boolean; text: string }) {
  return (
    <View style={{ flexDirection: 'row', gap: spacing.sm, alignItems: 'center', minHeight: 32 }}>
      <Text style={[typography.subheading, { color: done ? colors.primary : on ? colors.ink : colors.inkMuted, width: 22 }]}>
        {done ? '✓' : on ? '●' : '○'}
      </Text>
      <Text style={[typography.body, { color: on || done ? colors.ink : colors.inkMuted, flex: 1 }]}>{text}</Text>
    </View>
  );
}

const st = StyleSheet.create({
  bar: { height: 12, borderRadius: radius.pill, backgroundColor: colors.surfaceSunken, overflow: 'hidden' },
  barFill: { height: 12, backgroundColor: colors.primary },
});
