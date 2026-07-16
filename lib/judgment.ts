import {
  COVERAGE_THRESHOLD,
  JUDGMENT_SCORE,
  PITCH_RANGE,
  PITCH_TOLERANCE,
  type Judgment,
} from "./constants";
import { midiToFrequency } from "./pitch";

/**
 * 依音高誤差百分比判定音準評價。
 * 用「頻率」而非「MIDI 數值」計算誤差比例——MIDI number 是線性的音高刻度，
 * 同樣的百分比在高音區代表好幾個半音、在低音區卻不到一個半音，容許度會隨音域大幅跑掉。
 * 換成頻率比例後，同一個百分比在任何音域都對應大致相同的半音數，難度才會一致。
 */
export function judgePitch(actualMidi: number, targetMidi: number): Judgment {
  const targetFreq = midiToFrequency(targetMidi);
  const actualFreq = midiToFrequency(actualMidi);
  const errorRatio = Math.abs(actualFreq - targetFreq) / targetFreq;
  if (errorRatio <= PITCH_TOLERANCE.PERFECTO) return "PERFECTO";
  if (errorRatio <= PITCH_TOLERANCE.NICE) return "NICE";
  if (errorRatio <= PITCH_TOLERANCE.MEH) return "MEH";
  return "MISS";
}

const PITCH_QUALITY_WEIGHT: Record<Judgment, number> = {
  PERFECTO: 1,
  NICE: 0.7,
  MEH: 0.4,
  MISS: 0,
};

/**
 * 單一 frame 的「有效吹奏權重」（0~1）。只該在玩家按住左鍵的 frame 呼叫，
 * 用來把音準品質換算成可累加的覆蓋率權重。
 */
export function pitchQualityWeight(actualMidi: number, targetMidi: number): number {
  return PITCH_QUALITY_WEIGHT[judgePitch(actualMidi, targetMidi)];
}

/**
 * 將游標高度（0 = 畫面底部, 1 = 畫面頂部）轉換為 MIDI 音高。
 */
export function cursorHeightToMidi(heightRatio: number): number {
  const clamped = Math.min(1, Math.max(0, heightRatio));
  const { MIN_MIDI, MAX_MIDI } = PITCH_RANGE;
  return MIN_MIDI + clamped * (MAX_MIDI - MIN_MIDI);
}

export interface NoteJudgmentResult {
  judgment: Judgment;
  score: number;
  /** 按住左鍵且音準達標的加權時間 / 音符總長，範圍 0~1 */
  coverageRatio: number;
}

/**
 * 判定邏輯核心：音符是長條形、有持續時間的——玩家必須在音符存在期間持續按住左鍵，
 * 並讓游標音高跟目標音高對準，才能累積覆蓋率。覆蓋率達到門檻即拿到對應評價。
 *
 * 純函數，不依賴任何遊戲狀態，方便單元測試：呼叫端只需要在每個 frame 累加
 * coverageRatio（見 GameCanvas 的 game loop），音符結束時呼叫一次本函數即可。
 */
export function judgeCoverage(coverageRatio: number): NoteJudgmentResult {
  let judgment: Judgment;
  if (coverageRatio >= COVERAGE_THRESHOLD.PERFECTO) judgment = "PERFECTO";
  else if (coverageRatio >= COVERAGE_THRESHOLD.NICE) judgment = "NICE";
  else if (coverageRatio >= COVERAGE_THRESHOLD.MEH) judgment = "MEH";
  else judgment = "MISS";

  return { judgment, score: JUDGMENT_SCORE[judgment], coverageRatio };
}
