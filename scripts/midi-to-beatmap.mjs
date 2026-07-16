import pkg from "@tonejs/midi";
import { readFileSync, writeFileSync } from "fs";

const { Midi } = pkg;

const [, , midiPath, trackIndexArg, outputId, title, artist] = process.argv;

if (!midiPath || trackIndexArg === undefined || !outputId || !title) {
  console.error(
    "用法: node scripts/midi-to-beatmap.mjs <midi路徑> <trackIndex> <outputId> <title> [artist]"
  );
  process.exit(1);
}

const trackIndex = Number(trackIndexArg);
const buf = readFileSync(midiPath);
const midi = new Midi(buf);
const track = midi.tracks[trackIndex];

if (!track || track.notes.length === 0) {
  console.error(`track ${trackIndex} 不存在或沒有音符`);
  process.exit(1);
}

// 依開始時間排序（同時間先取音高較高者，通常是主旋律音）
const rawNotes = [...track.notes].sort(
  (a, b) => a.time - b.time || b.midi - a.midi
);

// 遊戲需要單音（monophonic）序列：貪婪演算法過濾掉與已選音符重疊的和聲音
const notes = [];
let lastEndTime = -Infinity;
for (const note of rawNotes) {
  if (note.time + 0.02 < lastEndTime) continue; // 與前一個已選音符重疊，視為和聲，跳過
  notes.push({
    startTime: Math.round(note.time * 1000),
    duration: Math.round(note.duration * 1000),
    targetPitch: note.midi,
  });
  lastEndTime = note.time + note.duration;
}

const bpm = midi.header.tempos[0]?.bpm ?? 120;
const notesPerSecond = notes.length / (notes[notes.length - 1].startTime / 1000);
const difficulty = Math.max(1, Math.min(10, Math.round(notesPerSecond * 3)));

const beatmap = {
  id: outputId,
  title,
  artist: artist || "未知",
  audioSrc: `/songs/${outputId}.mp3`,
  bpm: Math.round(bpm),
  difficulty,
  notes,
};

const outPath = `public/songs/${outputId}.json`;
writeFileSync(outPath, JSON.stringify(beatmap, null, 2) + "\n");
console.log(`已產生 ${outPath}（${notes.length} 個音符，取自 track ${trackIndex} "${track.name}"）`);
