import { describe, expect, it } from 'vitest';

import { isLocalPoseUrl } from '../network';

describe('姿勢推定の WebView は端末内の URL だけ開く（ゲート3 D6）', () => {
  it('file / blob / data / about は許す', () => {
    for (const u of ['file:///data/user/0/app/files/swinglab-pose/pose.html', 'blob:file:///abc', 'data:text/plain,x', 'about:blank']) {
      expect(isLocalPoseUrl(u)).toBe(true);
    }
  });
  it('外の URL・アプリの scheme・空は止める', () => {
    for (const u of ['https://odml.pa.googleapis.com/v1/log', 'http://example.com', 'intent://x', 'swinglab://auth', 'javascript:alert(1)', '', null, undefined]) {
      expect(isLocalPoseUrl(u)).toBe(false);
    }
  });
});
