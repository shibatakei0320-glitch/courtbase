/** S04 動画の取り込み・トリミング（0.5〜4秒）。元の動画は変更しない。 */
import * as ImagePicker from 'expo-image-picker';
import { router, Stack, useLocalSearchParams } from 'expo-router';
import { useVideoPlayer, VideoView } from 'expo-video';
import { useEffect, useState } from 'react';
import { Linking, View } from 'react-native';

import { Body, Button, Card, H2, Meta, Notice, Screen, Segmented } from '@/components/ui';
import { TrimBar } from '@/components/trimBar';
import { fmt, permissions, s04 } from '@/copy/ja';
import { missing } from '@/copy/missing';
import { defaultTrim, TRIM_MAX_SEC, trimValid, type Trim } from '@/lib/trim';
import { useApp } from '@/state/app';
import { colors, radius } from '@/theme';

type Picked = { uri: string; duration: number; width: number; height: number };

export default function ImportScreen() {
  const params = useLocalSearchParams<{ uri?: string; duration?: string; w?: string; h?: string }>();
  const { setDraft, draft } = useApp();
  const [picked, setPicked] = useState<Picked | null>(
    params.uri
      ? { uri: params.uri, duration: Number(params.duration) || 0, width: Number(params.w) || 0, height: Number(params.h) || 0 }
      : draft
        ? { uri: draft.videoUri, duration: draft.duration, width: draft.width, height: draft.height }
        : null,
  );
  const [trim, setTrim] = useState<Trim>(draft?.trim ?? defaultTrim(picked?.duration ?? 0));
  const [fpsChoice, setFpsChoice] = useState<30 | 60>(draft?.fpsChoice ?? 30);
  const [error, setError] = useState<string | null>(null);
  const [denied, setDenied] = useState(false);
  const player = useVideoPlayer(picked?.uri ?? null, (p) => {
    p.muted = true;
    p.loop = false;
  });

  // 読み込めたら：長さ（ピッカーで取れなかったとき）と、動画のコマ数（fps）を読む
  const [detectedFps, setDetectedFps] = useState<number | null>(null);
  useEffect(() => {
    const sub = player.addListener('sourceLoad', (e) => {
      const d = e.duration ?? player.duration;
      setPicked((p) => (p && !(p.duration > 0) && d > 0 ? { ...p, duration: d } : p));
      if (d > 0) setTrim((t) => (t.end > 0 ? t : defaultTrim(d)));
      const fr = e.availableVideoTracks?.find((v) => v.frameRate)?.frameRate ?? null;
      setDetectedFps(fr ? Math.round(fr) : null);
      if (fr) setFpsChoice(fr >= 50 ? 60 : 30);
    });
    return () => sub.remove();
  }, [player]);

  const pick = async () => {
    setError(null);
    const perm = await ImagePicker.getMediaLibraryPermissionsAsync();
    if (perm.status === 'denied' && !perm.canAskAgain) {
      setDenied(true);
      return;
    }
    try {
      const r = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['videos'], quality: 1, allowsMultipleSelection: false });
      if (r.canceled || !r.assets[0]) return;
      const a = r.assets[0];
      if (a.type && a.type !== 'video') return setError(s04.errors.unsupported);
      const duration = (a.duration ?? 0) / 1000;
      setPicked({ uri: a.uri, duration, width: a.width, height: a.height });
      setTrim(defaultTrim(duration));
      if (duration > 60) setError(s04.errors.tooLong);
    } catch {
      setError(s04.errors.unsupported);
    }
  };

  const seek = (sec: number) => {
    try {
      player.pause();
      player.currentTime = sec;
    } catch {
      // 読み込み前
    }
  };
  const playRange = () => {
    seek(trim.start);
    player.play();
    const ms = (trim.end - trim.start) * 1000;
    setTimeout(() => player.pause(), ms);
  };

  const next = () => {
    if (!picked) return;
    setDraft({
      ...(draft ?? {}),
      videoUri: picked.uri,
      duration: picked.duration,
      width: picked.width,
      height: picked.height,
      trim,
      fpsChoice,
    });
    router.push('/new/conditions');
  };

  const aspect = picked && picked.width && picked.height ? picked.width / picked.height : 9 / 16;
  const ok = !!picked && trimValid(trim, picked.duration) && !(detectedFps != null && detectedFps < 24);

  return (
    <>
      <Stack.Screen options={{ title: s04.title }} />
      <Screen footer={<Button title={s04.next} onPress={next} disabled={!ok} />}>
        {denied ? (
          <Card>
            <Body>{permissions.denied.photoLibrary}</Body>
            <Button kind="secondary" title={permissions.denied.openSettings} onPress={() => Linking.openSettings()} />
          </Card>
        ) : null}
        {error ? <Notice tone="warn">{error}</Notice> : null}
        {!picked ? (
          <Card>
            <Body>{permissions.prePrompt.photoLibrary.body}</Body>
            <Button title={s04.pick} onPress={pick} />
          </Card>
        ) : (
          <>
            <View
              style={{
                width: '100%',
                aspectRatio: Math.max(0.5, Math.min(aspect, 1.8)),
                maxHeight: 420,
                backgroundColor: colors.videoBg,
                borderRadius: radius.lg,
                overflow: 'hidden',
              }}
            >
              <VideoView player={player} style={{ flex: 1 }} contentFit="contain" nativeControls={false} />
            </View>
            <Meta>{s04.hint}</Meta>
            {picked.duration > 0 ? (
              <TrimBar duration={picked.duration} trim={trim} fps={fpsChoice} onChange={setTrim} onSeek={seek} />
            ) : null}
            <Meta>{fmt(s04.maxLength, { max: TRIM_MAX_SEC })}</Meta>
            <Button kind="secondary" title={missing.s04.playRange} onPress={playRange} />
            <Card>
              <H2>{missing.s04.fpsHeading}</H2>
              <Segmented
                value={fpsChoice}
                onChange={setFpsChoice}
                options={[
                  { value: 30, label: missing.s04.fpsOptions[30] },
                  { value: 60, label: missing.s04.fpsOptions[60] },
                ]}
              />
              <Meta>{missing.s04.fpsHelp}</Meta>
              {detectedFps ? <Meta>{fmt(s04.fps, { fps: detectedFps })}</Meta> : null}
              {detectedFps != null && detectedFps < 24 ? (
                <Notice tone="alert">{fmt(s04.errors.tooLowFps, { fps: detectedFps })}</Notice>
              ) : fpsChoice === 30 ? (
                <Notice tone="warn">{fmt(s04.errors.lowFps, { fps: detectedFps ?? 30 })}</Notice>
              ) : null}
            </Card>
            <Button kind="link" title={s04.pick} onPress={pick} />
          </>
        )}
      </Screen>
    </>
  );
}
