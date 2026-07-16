/** 將 MIDI note number 轉換為頻率（Hz） */
export function midiToFrequency(midi: number): number {
  return 440 * Math.pow(2, (midi - 69) / 12);
}
