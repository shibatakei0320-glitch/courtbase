/**
 * ラリーの共有の静止画を作る：そのコマの画像の上に HUD（上の帯・軌跡・バウンドの輪・下の帯の着地点）を重ねて描き、
 * 1枚の JPEG に焼き込む（react-native-view-shot）。画面の外に描くので、見ている画面は変わらない。
 * 焼き込めなかったとき（Web・古い端末など）は、HUD なしのコマ（makeStills）に戻す。動画・音声は送らない。
 */
import { useEffect, useRef, useState } from 'react';
import { Image, View, type ViewInstance } from 'react-native';

import type { StillUpload } from '@/api/types';
import { hudAt, overlayAt } from '@/lib/rallyView';
import { bakeStill, frameImage, makeStills } from '@/state/stills';
import { deleteFileUri } from '@/storage/kv';
import type { RallyRecord } from '@/storage/rally';
import { rallyHud as H } from '@/theme';

import { HudBottom, HudTop, HudVideoLayer } from './rallyHud';

/** 焼き込む画像の幅（論理 px）と、書き出す JPEG の幅（px） */
const STILL_W = 390;
const OUT_W = 780;

/** 静止画1枚の見た目（上の帯・コマ＋重ね描き・下の帯）。record の時刻 t（解析範囲の始まりからの秒）の HUD */
export function RallyHudStill({ record, t, imageUri, onLoad }: { record: RallyRecord; t: number; imageUri: string | null; onLoad?: () => void }) {
  const model = hudAt(record, t);
  const overlay = overlayAt(record, model.latest, t);
  const aspect = record.video.width && record.video.height ? record.video.width / record.video.height : 16 / 9;
  const w = STILL_W;
  const h = Math.round(w / aspect);
  return (
    <View style={{ width: w, backgroundColor: H.band }}>
      <HudTop model={model} />
      <View style={{ width: w, height: h, backgroundColor: '#000' }}>
        {imageUri ? <Image source={{ uri: imageUri }} onLoad={onLoad} onError={onLoad} style={{ position: 'absolute', width: w, height: h }} resizeMode="contain" /> : null}
        <HudVideoLayer w={w} h={h} model={model} overlay={overlay} />
      </View>
      <HudBottom model={model} />
    </View>
  );
}

export function stillHeight(record: Pick<RallyRecord, 'video'>): number {
  const aspect = record.video.width && record.video.height ? record.video.width / record.video.height : 16 / 9;
  return Math.round(STILL_W / aspect) + H.layout.portrait.topBand + H.layout.portrait.bottomBand;
}

/** times の静止画を順に焼き込み、できたら onDone（画面の外に置く） */
export function RallyStillBaker({ record, times, onDone }: { record: RallyRecord; times: number[]; onDone: (stills: StillUpload[]) => void }) {
  const [i, setI] = useState(0);
  const [frame, setFrame] = useState<{ t: number; uri: string } | null>(null);
  const out = useRef<StillUpload[]>([]);
  const failed = useRef<number[]>([]);
  const ref = useRef<ViewInstance>(null);
  const done = useRef(false);

  useEffect(() => {
    if (i < times.length) {
      let alive = true;
      const t = times[i];
      frameImage(record.video.localUri, record.video.range.start + t).then((uri) => {
        if (!alive) return deleteFileUri(uri);
        if (uri) setFrame({ t, uri });
        else {
          failed.current.push(t);
          setI((x) => x + 1);
        }
      });
      return () => {
        alive = false;
      };
    }
    if (done.current) return;
    done.current = true;
    // 焼き込めなかったコマは HUD なしで作る（今までどおり）
    const rest = failed.current;
    (rest.length ? makeStills(record.video.localUri, record.video.range.start, rest) : Promise.resolve([])).then((plain) => {
      const all = [...out.current, ...plain].sort((a, b) => a.t - b.t);
      onDone(all);
    });
  }, [i, times, record, onDone]);

  const capture = async () => {
    if (!frame) return;
    // 画像の描画を待ってから写す
    await new Promise((r) => setTimeout(r, 120));
    const b64 = await bakeStill(ref, { width: OUT_W, height: Math.round((stillHeight(record) * OUT_W) / STILL_W) });
    if (b64) out.current.push({ t: frame.t, jpegBase64: b64 });
    else failed.current.push(frame.t);
    deleteFileUri(frame.uri);
    setFrame(null);
    setI((x) => x + 1);
  };

  if (!frame) return null;
  return (
    <View pointerEvents="none" style={{ position: 'absolute', left: -10000, top: 0 }} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      <View ref={ref} collapsable={false}>
        <RallyHudStill key={frame.t} record={record} t={frame.t} imageUri={frame.uri} onLoad={capture} />
      </View>
    </View>
  );
}
