import pkg from "@tonejs/midi";
const { Midi } = pkg;
import { readFileSync, readdirSync } from "fs";
import { join } from "path";

const dir = process.argv[2];
const files = readdirSync(dir).filter((f) => f.toLowerCase().endsWith(".mid"));

for (const file of files) {
  const buf = readFileSync(join(dir, file));
  const midi = new Midi(buf);
  console.log(`\n=== ${file} ===`);
  console.log(`duration: ${midi.duration.toFixed(1)}s, tempos:`, midi.header.tempos.map(t => t.bpm.toFixed(1)));
  midi.tracks.forEach((track, i) => {
    if (track.notes.length === 0) return;
    const pitches = track.notes.map(n => n.midi);
    console.log(
      `  track ${i}: name="${track.name}" channel=${track.channel} instrument="${track.instrument.name}" percussion=${track.instrument.percussion} notes=${track.notes.length} pitchRange=${Math.min(...pitches)}-${Math.max(...pitches)}`
    );
  });
}
