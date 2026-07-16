// 譜面中的單一音符
export interface BeatmapNote {
  /** 音符開始時間，相對於 BGM 播放起點（毫秒） */
  startTime: number;
  /** 音符持續時間（毫秒） */
  duration: number;
  /** 目標音高，MIDI note number（0-127，中央 C = 60） */
  targetPitch: number;
  /** 歌詞或音節（選用，顯示在音符上） */
  lyric?: string;
}

export interface Beatmap {
  /** 譜面 ID，需對應 /public/songs/{id}.json */
  id: string;
  /** 歌曲標題 */
  title: string;
  /** 作曲者/來源 */
  artist: string;
  /** BGM 音訊檔路徑 */
  audioSrc: string;
  /** 每分鐘拍數 */
  bpm: number;
  /** 難度等級 1-10 */
  difficulty: number;
  /** 音符列表，需依 startTime 遞增排序 */
  notes: BeatmapNote[];
}

/**
 * 從 /public/songs/{songId}.json 載入並解析譜面。
 * 會依 startTime 排序並驗證基本欄位，避免譜面資料錯誤導致遊戲邏輯出錯。
 */
export async function loadBeatmap(songId: string): Promise<Beatmap> {
  const res = await fetch(`/songs/${songId}.json`);
  if (!res.ok) {
    throw new Error(`無法載入譜面：${songId}（HTTP ${res.status}）`);
  }

  const data = (await res.json()) as Beatmap;
  validateBeatmap(data);

  return {
    ...data,
    notes: [...data.notes].sort((a, b) => a.startTime - b.startTime),
  };
}

function validateBeatmap(data: Beatmap): void {
  if (!data.id || !data.audioSrc || !Array.isArray(data.notes)) {
    throw new Error("譜面格式錯誤：缺少必要欄位（id / audioSrc / notes）");
  }

  for (const note of data.notes) {
    if (
      typeof note.startTime !== "number" ||
      typeof note.duration !== "number" ||
      typeof note.targetPitch !== "number" ||
      note.targetPitch < 0 ||
      note.targetPitch > 127
    ) {
      throw new Error(`譜面格式錯誤：音符資料不合法 ${JSON.stringify(note)}`);
    }
  }
}
