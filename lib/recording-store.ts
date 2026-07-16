export interface StoredRecording {
  blob: Blob;
  url: string;
  /** 演奏的歌曲標題，用於影片下載檔名 */
  title: string;
  recordedAt: number;
}

/**
 * 保存「最近一次演奏」的錄影，讓結算頁能拿到 play 頁產出的影片。
 * Next.js 的 router.push 是 client-side 導航、document 不會重載，
 * 所以 blob URL 在跨頁後仍然有效；重新整理頁面後錄影即失效（僅存在記憶體）。
 */
let current: StoredRecording | null = null;

export function setRecording(recording: StoredRecording): void {
  if (current) URL.revokeObjectURL(current.url);
  current = recording;
}

export function getRecording(): StoredRecording | null {
  return current;
}

export function clearRecording(): void {
  if (current) URL.revokeObjectURL(current.url);
  current = null;
}
