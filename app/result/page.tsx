import Link from "next/link";
import { JUDGMENT_SCORE } from "@/lib/constants";
import RecordingPanel from "./RecordingPanel";

interface ResultPageProps {
  searchParams: Promise<{ [key: string]: string | string[] | undefined }>;
}

function toNumber(value: string | string[] | undefined): number {
  const raw = Array.isArray(value) ? value[0] : value;
  const parsed = Number(raw ?? 0);
  return Number.isFinite(parsed) ? parsed : 0;
}

function toText(value: string | string[] | undefined, fallback: string): string {
  const raw = Array.isArray(value) ? value[0] : value;
  return raw ?? fallback;
}

export default async function ResultPage({ searchParams }: ResultPageProps) {
  const params = await searchParams;

  const title = toText(params.title, "未知曲目");
  const score = toNumber(params.score);
  const maxCombo = toNumber(params.combo);
  const perfecto = toNumber(params.perfecto);
  const nice = toNumber(params.nice);
  const meh = toNumber(params.meh);
  const miss = toNumber(params.miss);
  const totalNotes = perfecto + nice + meh + miss;
  const maxScore = totalNotes * JUDGMENT_SCORE.PERFECTO;
  const accuracy = maxScore > 0 ? Math.round((score / maxScore) * 1000) / 10 : 0;

  return (
    <main className="flex flex-1 flex-col items-center justify-center gap-8 px-6 py-16 text-center">
      <div>
        <p className="text-sm text-neutral-500">{title}</p>
        <h1 className="text-6xl font-black tracking-tight">{score}</h1>
        <p className="text-sm text-neutral-400">分 · 正確率 {accuracy}%</p>
      </div>

      <dl className="grid w-full max-w-sm grid-cols-2 gap-3 text-left">
        <ResultStat label="Perfecto" value={perfecto} color="text-sky-500" />
        <ResultStat label="Nice" value={nice} color="text-emerald-500" />
        <ResultStat label="Meh" value={meh} color="text-amber-500" />
        <ResultStat label="Miss" value={miss} color="text-red-500" />
        <div className="col-span-2 rounded-xl border border-neutral-200 px-4 py-3 dark:border-neutral-800">
          <dt className="text-xs font-medium text-amber-400">最大連擊 Max Combo</dt>
          <dd className="text-2xl font-bold">{maxCombo}</dd>
        </div>
      </dl>

      <RecordingPanel />

      <Link
        href="/"
        className="rounded-full bg-sky-500 px-10 py-3 text-lg font-semibold text-white shadow-lg shadow-sky-500/30 transition hover:bg-sky-400 active:scale-95"
      >
        回到選曲畫面
      </Link>
    </main>
  );
}

function ResultStat({ label, value, color }: { label: string; value: number; color: string }) {
  return (
    <div className="rounded-xl border border-neutral-200 px-4 py-3 dark:border-neutral-800">
      <dt className={`text-xs font-medium ${color}`}>{label}</dt>
      <dd className="text-2xl font-bold">{value}</dd>
    </div>
  );
}
