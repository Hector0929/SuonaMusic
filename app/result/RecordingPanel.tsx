"use client";

import { useSyncExternalStore } from "react";
import { getRecording } from "@/lib/recording-store";

// store 內容只在演奏結束時寫入一次，掛載後不會再變動，訂閱是 no-op
const subscribe = () => () => {};

/**
 * 顯示上一場演奏的錄影：預覽播放 + 下載。
 * 錄影只存在記憶體（blob URL），重新整理頁面後就拿不到，此時整個面板不顯示。
 */
export default function RecordingPanel() {
  const recording = useSyncExternalStore(subscribe, getRecording, () => null);

  if (!recording) return null;

  const safeTitle = recording.title.replace(/[\\/:*?"<>|]/g, "_");
  const timestamp = new Date(recording.recordedAt)
    .toISOString()
    .slice(0, 16)
    .replace("T", "_")
    .replace(":", "");

  return (
    <section className="w-full max-w-xl space-y-3">
      <h2 className="text-sm font-semibold text-neutral-500">🎥 你的演奏影片</h2>
      <video
        src={recording.url}
        controls
        playsInline
        className="w-full rounded-2xl border border-neutral-200 bg-black shadow-lg dark:border-neutral-800"
      />
      <div className="flex items-center justify-between gap-3">
        <p className="text-xs text-neutral-400">
          影片僅暫存於瀏覽器，重新整理後會消失，記得下載保存
        </p>
        <a
          href={recording.url}
          download={`SuonaMusic_${safeTitle}_${timestamp}.webm`}
          className="shrink-0 rounded-full border border-sky-500 px-5 py-2 text-sm font-semibold text-sky-500 transition hover:bg-sky-500 hover:text-white active:scale-95"
        >
          下載影片
        </a>
      </div>
    </section>
  );
}
