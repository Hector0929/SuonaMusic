"use client";

import { use, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import GameCanvas, { type GameSummary } from "@/components/GameCanvas";
import { loadBeatmap, type Beatmap } from "@/lib/beatmap";

interface PlayPageProps {
  params: Promise<{ songId: string }>;
}

export default function PlayPage({ params }: PlayPageProps) {
  const { songId } = use(params);
  const router = useRouter();

  const [beatmap, setBeatmap] = useState<Beatmap | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;

    loadBeatmap(songId)
      .then((data) => {
        if (!cancelled) setBeatmap(data);
      })
      .catch((err: Error) => {
        if (!cancelled) setError(err.message);
      });

    return () => {
      cancelled = true;
    };
  }, [songId]);

  const handleFinish = (summary: GameSummary) => {
    const query = new URLSearchParams({
      title: beatmap?.title ?? songId,
      score: String(summary.score),
      combo: String(summary.maxCombo),
      perfecto: String(summary.counts.PERFECTO),
      nice: String(summary.counts.NICE),
      meh: String(summary.counts.MEH),
      miss: String(summary.counts.MISS),
    });
    router.push(`/result?${query.toString()}`);
  };

  if (error) {
    return (
      <main className="flex flex-1 flex-col items-center justify-center gap-4 px-6 text-center">
        <p className="text-lg font-semibold text-red-500">譜面載入失敗</p>
        <p className="text-sm text-neutral-500">{error}</p>
      </main>
    );
  }

  if (!beatmap) {
    return (
      <main className="flex flex-1 items-center justify-center">
        <p className="text-neutral-500">載入譜面中…</p>
      </main>
    );
  }

  return (
    <main className="flex flex-1 flex-col items-center justify-center gap-4 px-4 py-6">
      <div className="text-center">
        <h1 className="text-2xl font-bold">{beatmap.title}</h1>
        <p className="text-sm text-neutral-500">{beatmap.artist}</p>
      </div>
      <GameCanvas beatmap={beatmap} onFinish={handleFinish} onQuit={() => router.push("/")} />
    </main>
  );
}
