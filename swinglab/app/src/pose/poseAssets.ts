/**
 * 同梱アセット（assets/pose/*、scripts/build-pose-assets.mjs が作る）を端末のアプリ領域の1つのフォルダにそろえる。
 *
 * WebView は file:// でページを開き、同じフォルダの WASM・モデル・取り込んだ動画を XHR / <video> で読む。
 * iOS の WKWebView は allowingReadAccessToURL で許したフォルダしか読めないため、動画もこのフォルダへコピーする。
 */
import { Asset } from 'expo-asset';
import { Directory, File, Paths } from 'expo-file-system';

import { excludeFromBackup } from '../storage/backup';

/* eslint-disable @typescript-eslint/no-require-imports */
const POSE_ASSETS: { name: string; module: number }[] = [
  { name: 'pose.html', module: require('../../assets/pose/pose.html') },
  { name: 'vision_wasm_internal.jstxt', module: require('../../assets/pose/vision_wasm_internal.jstxt') },
  { name: 'vision_wasm_internal.wasm', module: require('../../assets/pose/vision_wasm_internal.wasm') },
  { name: 'model.task', module: require('../../assets/pose/model.task') },
];
const manifest: { tasksVision: string; model: string; modelSha256: string } = require('../../assets/pose/manifest.json');
/* eslint-enable @typescript-eslint/no-require-imports */

export type PoseRuntime = {
  /** フォルダの file:// URI（末尾 /） */
  dirUri: string;
  htmlUri: string;
  model: string;
  tasksVision: string;
};

const VERSION_FILE = 'version.txt';
let preparing: Promise<PoseRuntime> | null = null;

function runtimeDir(): Directory {
  return new Directory(Paths.document, 'swinglab-pose');
}

/** 初回（またはアセット更新後）だけコピーする。2回目以降はすぐ返る。 */
export function preparePoseRuntime(): Promise<PoseRuntime> {
  if (!preparing) {
    preparing = doPrepare().catch((e) => {
      preparing = null;
      throw e;
    });
  }
  return preparing;
}

async function doPrepare(): Promise<PoseRuntime> {
  const dir = runtimeDir();
  const versionKey = `${manifest.tasksVision}:${manifest.modelSha256}:${POSE_ASSETS.length}`;
  const versionFile = new File(dir, VERSION_FILE);
  const upToDate =
    dir.exists &&
    versionFile.exists &&
    (await versionFile.text()) === versionKey &&
    POSE_ASSETS.every((a) => new File(dir, a.name).exists);

  if (!upToDate) {
    if (dir.exists) dir.delete();
    dir.create({ intermediates: true, idempotent: true });
    for (const a of POSE_ASSETS) {
      const asset = Asset.fromModule(a.module);
      await asset.downloadAsync();
      if (!asset.localUri) throw new Error(`asset not available: ${a.name}`);
      await new File(asset.localUri).copy(new File(dir, a.name));
    }
    await versionFile.write(versionKey);
  }
  // 解析中の動画のコピーを置くフォルダなので、バックアップから外す（ゲート3 D5）
  excludeFromBackup(dir.uri);
  const dirUri = dir.uri.endsWith('/') ? dir.uri : `${dir.uri}/`;
  return { dirUri, htmlUri: `${dirUri}pose.html`, model: manifest.model, tasksVision: manifest.tasksVision };
}

/** 取り込んだ動画を WebView が読めるフォルダへコピーし、その file:// URI を返す（前の動画は消す） */
export async function stageVideo(videoUri: string): Promise<string> {
  const rt = await preparePoseRuntime();
  const dir = new Directory(rt.dirUri);
  for (const item of dir.list()) {
    if (item instanceof File && item.name.startsWith('input-')) item.delete();
  }
  const ext = (videoUri.split('?')[0].match(/\.([a-zA-Z0-9]{2,5})$/)?.[1] ?? 'mp4').toLowerCase();
  const dest = new File(dir, `input-${Date.now()}.${ext}`);
  await new File(videoUri).copy(dest);
  return dest.uri;
}

/** 解析が終わったら動画のコピーを消す（動画は端末の外に出さない・残さない） */
export function clearStagedVideos(): void {
  const dir = runtimeDir();
  if (!dir.exists) return;
  for (const item of dir.list()) {
    if (item instanceof File && item.name.startsWith('input-')) item.delete();
  }
}
