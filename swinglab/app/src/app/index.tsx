/**
 * 開発用の確認画面（ゲート1）: 動画を選ぶ → 条件を選ぶ → 端末内で姿勢推定 → 解析エンジン → 結果の要約。
 * 本番の画面（結果・コマ送り・共有）は次のゲートで企画・デザイン・ライティング部の成果物に沿って作る。
 * ここの文言は開発用の仮置き（正式な文言は src/copy/ja.ts）。
 */
import * as ImagePicker from 'expo-image-picker';
import { Stack } from 'expo-router';
import { useRef, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import { analyzeSwing, AnalysisError, type AnalysisResult, type Conditions } from '@/analysis';
import { defaultRules } from '@/analysis/defaultRules';
import { PoseEstimator, type PoseEstimatorHandle, type PoseEstimatorStatus } from '@/pose/PoseEstimator';
import { colors, radius, spacing } from '@/theme';

const STROKES: Conditions['stroke'][] = ['serve', 'forehand', 'backhand_one', 'backhand_two'];
const HANDS: Conditions['hand'][] = ['right', 'left'];
const VIEWS: Conditions['view'][] = ['side', 'back', 'front'];

function Choice<T extends string>({ values, value, onChange }: { values: T[]; value: T; onChange: (v: T) => void }) {
  return (
    <View style={styles.row}>
      {values.map((v) => (
        <Pressable
          key={v}
          accessibilityRole="button"
          accessibilityState={{ selected: v === value }}
          onPress={() => onChange(v)}
          style={[styles.chip, v === value && styles.chipOn]}
        >
          <Text style={[styles.chipText, v === value && styles.chipTextOn]}>{v}</Text>
        </Pressable>
      ))}
    </View>
  );
}

export default function DevAnalyzeScreen() {
  const pose = useRef<PoseEstimatorHandle>(null);
  const [status, setStatus] = useState<PoseEstimatorStatus>('preparing');
  const [statusDetail, setStatusDetail] = useState('');
  const [progress, setProgress] = useState<[number, number] | null>(null);
  const [cond, setCond] = useState<Conditions>({ stroke: 'serve', hand: 'right', view: 'side' });
  const [sampleFps, setSampleFps] = useState<'30' | '60'>('30');
  const [videoUri, setVideoUri] = useState<string | null>(null);
  const [result, setResult] = useState<AnalysisResult | null>(null);
  const [error, setError] = useState<string | null>(null);

  const pick = async () => {
    const r = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['videos'], quality: 1 });
    if (!r.canceled && r.assets[0]) {
      setVideoUri(r.assets[0].uri);
      setResult(null);
    }
  };

  const run = async () => {
    if (!videoUri || !pose.current) return;
    setError(null);
    setResult(null);
    try {
      const { track, stats } = await pose.current.estimate(videoUri, { sampleFps: Number(sampleFps) });
      setStatusDetail(`${stats.detectedFrames}/${stats.totalFrames} frames, ${stats.elapsedMs}ms, ${stats.delegate}`);
      setResult(analyzeSwing(track, cond, defaultRules));
    } catch (e) {
      setError(e instanceof AnalysisError ? `${e.code}: ${e.message}` : String(e));
    }
  };

  return (
    <>
      <Stack.Screen options={{ title: 'SwingLab（開発用）' }} />
      <PoseEstimator
        ref={pose}
        onStatus={(s, d) => {
          setStatus(s);
          if (d) setStatusDetail(d);
        }}
        onProgress={(done, total) => setProgress([done, total])}
      />
      <ScrollView contentContainerStyle={styles.container}>
        <Text style={styles.label}>
          姿勢推定: {status} {statusDetail}
        </Text>
        <Pressable accessibilityRole="button" style={styles.button} onPress={pick}>
          <Text style={styles.buttonText}>{videoUri ? '動画を選び直す' : '動画を選ぶ'}</Text>
        </Pressable>
        <Choice values={STROKES} value={cond.stroke} onChange={(stroke) => setCond({ ...cond, stroke })} />
        <Choice values={HANDS} value={cond.hand} onChange={(hand) => setCond({ ...cond, hand })} />
        <Choice values={VIEWS} value={cond.view} onChange={(view) => setCond({ ...cond, view })} />
        <Choice values={['30', '60'] as const as unknown as ('30' | '60')[]} value={sampleFps} onChange={setSampleFps} />
        <Pressable
          accessibilityRole="button"
          style={[styles.button, (!videoUri || status !== 'ready') && styles.buttonDisabled]}
          disabled={!videoUri || status !== 'ready'}
          onPress={run}
        >
          <Text style={styles.buttonText}>解析する</Text>
        </Pressable>
        {status === 'busy' && progress && (
          <Text style={styles.label}>
            {progress[0]} / {progress[1]}
          </Text>
        )}
        {error && <Text style={styles.error}>{error}</Text>}
        {result && (
          <Text selectable style={styles.mono}>
            {JSON.stringify(
              {
                overall: result.overall,
                confidence: result.confidence,
                impactFrame: result.phases.impactFrame,
                injury: result.injuryRisks.map((j) => [j.ruleId, j.level, j.value, j.reason ?? '']),
                efficiency: result.efficiency.map((j) => [j.ruleId, j.level, j.value, j.reason ?? '']),
                chain: result.chain.segments.map((s) => [s.id, s.peakT, s.peakSpeed && Math.round(s.peakSpeed)]),
              },
              null,
              1,
            )}
          </Text>
        )}
      </ScrollView>
    </>
  );
}

const styles = StyleSheet.create({
  container: { padding: spacing.lg, gap: spacing.md },
  row: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
  chip: {
    paddingHorizontal: spacing.md,
    minHeight: 44,
    justifyContent: 'center',
    borderRadius: radius.pill,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
  },
  chipOn: { backgroundColor: colors.primary, borderColor: colors.primary },
  chipText: { color: colors.ink },
  chipTextOn: { color: colors.inkInverse },
  button: {
    minHeight: 52,
    borderRadius: radius.md,
    backgroundColor: colors.primary,
    alignItems: 'center',
    justifyContent: 'center',
  },
  buttonDisabled: { opacity: 0.4 },
  buttonText: { color: colors.inkInverse, fontWeight: '600' },
  label: { color: colors.ink2 },
  error: { color: '#B42318' },
  mono: { fontFamily: 'Courier', fontSize: 11, color: colors.ink },
});
