// 音高容許誤差（相對於目標音高的百分比，例如 0.08 = ±8%）
export const PITCH_TOLERANCE = {
  PERFECTO: 0.08,
  NICE: 0.2,
  MEH: 0.35,
} as const;

// 音符判定採「有效覆蓋率」：音符存在期間內，按住左鍵且音高對準的加權時間 / 音符總長。
// 覆蓋率達到門檻才拿到對應評價，玩家必須持續按住左鍵並跟著音高走才能過關。
export const COVERAGE_THRESHOLD = {
  PERFECTO: 0.85,
  NICE: 0.6,
  MEH: 0.3,
} as const;

// 各評價對應的分數（每個音符的滿分）
export const JUDGMENT_SCORE = {
  PERFECTO: 1000,
  NICE: 700,
  MEH: 300,
  MISS: 0,
} as const;

export type Judgment = "PERFECTO" | "NICE" | "MEH" | "MISS";

// 音高游標可移動的 MIDI note 範圍（涵蓋目前所有譜面音符的音域）
export const PITCH_RANGE = {
  MIN_MIDI: 40,
  MAX_MIDI: 85,
} as const;

// 遊戲畫布邏輯解析度
export const CANVAS_WIDTH = 1280;
export const CANVAS_HEIGHT = 720;

// 音符從畫面右側出現到抵達判定線所需的時間（毫秒），越長越有時間反應
export const NOTE_APPROACH_TIME_MS = 2600;
