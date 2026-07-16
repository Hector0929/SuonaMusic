import Link from "next/link";

const SONG_LIST = [
  { id: "demo", title: "示範旋律（歡樂頌開頭）", artist: "Beethoven（改編示範）", difficulty: 1 },
  { id: "twinkle-twinkle", title: "小星星", artist: "傳統兒歌", difficulty: 4 },
  { id: "frere-jacques", title: "兩隻老虎（Frère Jacques）", artist: "傳統兒歌", difficulty: 6 },
  { id: "happy-birthday", title: "生日快樂", artist: "傳統兒歌", difficulty: 4 },
  { id: "shan-ding-hei-gou-xiong", title: "山頂黑狗兄", artist: "傳統台語歌謠", difficulty: 4 },
  { id: "gu-sheng-ruo-xiang", title: "鼓聲若響", artist: "傳統台語歌謠", difficulty: 1 },
  { id: "qian-ge-shang-xin-de-li-you", title: "1000個傷心的理由", artist: "流行歌曲改編", difficulty: 3 },
  {
    id: "nothing-gonna-change-my-love",
    title: "Nothing's Gonna Change My Love For You",
    artist: "Glenn Medeiros",
    difficulty: 3,
  },
];

export default function HomePage() {
  return (
    <main className="flex flex-1 flex-col items-center justify-center gap-10 px-6 py-16 text-center">
      <div className="space-y-3">
        <h1 className="text-5xl font-black tracking-tight sm:text-6xl">
          Suona<span className="text-sky-500">Music</span>
        </h1>
        <p className="text-sm text-neutral-500 dark:text-neutral-400">
          用音高玩出你的旋律 — 選一首歌開始吧
        </p>
      </div>

      <ul className="w-full max-w-md space-y-3">
        {SONG_LIST.map((song) => (
          <li key={song.id}>
            <Link
              href={`/play/${song.id}`}
              className="flex items-center justify-between rounded-xl border border-neutral-200 px-5 py-4 text-left transition hover:border-sky-500 hover:bg-sky-50 dark:border-neutral-800 dark:hover:bg-neutral-900"
            >
              <span>
                <span className="block font-semibold">{song.title}</span>
                <span className="block text-xs text-neutral-500 dark:text-neutral-400">
                  {song.artist}
                </span>
              </span>
              <span className="text-xs text-neutral-400">難度 {song.difficulty}</span>
            </Link>
          </li>
        ))}
      </ul>

      <Link
        href={`/play/${SONG_LIST[0].id}`}
        className="rounded-full bg-sky-500 px-10 py-3 text-lg font-semibold text-white shadow-lg shadow-sky-500/30 transition hover:bg-sky-400 active:scale-95"
      >
        開始遊戲
      </Link>
    </main>
  );
}
