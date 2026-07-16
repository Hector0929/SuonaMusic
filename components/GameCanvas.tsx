"use client";

import { useEffect, useRef, useState } from "react";
import { Application, Container, Graphics, Text } from "pixi.js";
import type { Beatmap, BeatmapNote } from "@/lib/beatmap";
import { cursorHeightToMidi, judgeCoverage, pitchQualityWeight } from "@/lib/judgment";
import {
  CANVAS_HEIGHT,
  CANVAS_WIDTH,
  NOTE_APPROACH_TIME_MS,
  PITCH_RANGE,
  type Judgment,
} from "@/lib/constants";
import { AudioEngine } from "./AudioEngine";
import { GameRecorder } from "./Recorder";
import { setRecording } from "@/lib/recording-store";

const JUDGMENT_LINE_X = 220;
const PX_PER_MS = CANVAS_WIDTH / NOTE_APPROACH_TIME_MS;
const NOTE_HEIGHT = 26;
const NOTE_COLOR = 0x38bdf8;
const NOTE_FADE_MS = 450;

const COUNTDOWN_START = 3;
const COUNTDOWN_STEP_MS = 700;
const RESUME_COUNTDOWN_STEP_MS = 500;

const JUDGMENT_FX: Record<Judgment, { color: number; label: string }> = {
  PERFECTO: { color: 0xfacc15, label: "Perfecto!!" },
  NICE: { color: 0x34d399, label: "Nice!" },
  MEH: { color: 0xfb923c, label: "Meh" },
  MISS: { color: 0xef4444, label: "Miss…" },
};

type GamePhase = "loading" | "ready" | "countdown" | "playing" | "paused" | "ended";

export interface GameSummary {
  score: number;
  maxCombo: number;
  counts: Record<Judgment, number>;
}

interface NoteSprite {
  note: BeatmapNote;
  graphic: Graphics;
  /** 被正確吹奏時顯示的白色高亮層 */
  glow: Graphics;
  width: number;
  judged: boolean;
  /** 判定後的淡出剩餘毫秒 */
  fadeMs: number;
  coveredWeightMs: number;
}

/** 命中特效與判定文字，動畫結束即銷毀 */
interface FxItem {
  node: Container;
  ttlMs: number;
  maxMs: number;
  kind: "ring" | "text";
}

interface GameCanvasProps {
  beatmap: Beatmap;
  onFinish?: (summary: GameSummary) => void;
  onQuit?: () => void;
}

/**
 * PixiJS 遊戲畫布：滑鼠 Y 軸持續控制音高，按住左鍵吹奏。
 * 遊戲狀態機：loading → ready → countdown → playing ⇄ paused → ended。
 * 判定邏輯委派給 lib/judgment.ts 的純函數（judgeCoverage）。
 */
export default function GameCanvas({ beatmap, onFinish, onQuit }: GameCanvasProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const [phase, setPhase] = useState<GamePhase>("loading");
  const [countdown, setCountdown] = useState(COUNTDOWN_START);
  const [hud, setHud] = useState({ score: 0, combo: 0 });
  const [resetKey, setResetKey] = useState(0);

  // MediaRecorder 在極舊瀏覽器不存在；初始值在 client 端計算（本元件是 client component）
  const [recordingSupported] = useState(
    () => typeof window !== "undefined" && "MediaRecorder" in window
  );
  const [recordEnabled, setRecordEnabled] = useState(false);
  const recordEnabledRef = useRef(recordEnabled);

  const controlsRef = useRef<{ begin: () => void; pause: () => void; resume: () => void } | null>(null);

  // callback props 與錄影開關存進 ref，遊戲迴圈的閉包才不會拿到過期的值
  const onFinishRef = useRef(onFinish);
  const onQuitRef = useRef(onQuit);
  useEffect(() => {
    onFinishRef.current = onFinish;
    onQuitRef.current = onQuit;
    recordEnabledRef.current = recordEnabled;
  });

  useEffect(() => {
    let disposed = false;
    let appDestroyed = false;
    let app: Application | null = null;
    let removeListeners: (() => void) | undefined;
    let countdownTimer: ReturnType<typeof setInterval> | null = null;
    let endedTimeout: ReturnType<typeof setTimeout> | null = null;
    const audioEngine = new AudioEngine();
    const recorder = new GameRecorder();

    // effect 閉包內的即時狀態鏡像：React state 更新是非同步的，
    // 遊戲迴圈與事件處理需要同步讀到當下的 phase
    let phaseLocal: GamePhase = "loading";
    const phaseSet = (p: GamePhase) => {
      phaseLocal = p;
      setPhase(p);
    };

    // React Strict Mode 在開發模式下會將 effect 執行兩次（mount → cleanup → mount），
    // 而 setup 是非同步的。用 appDestroyed 旗標確保 app.destroy() 只被呼叫一次。
    const destroyApp = () => {
      if (appDestroyed || !app) return;
      appDestroyed = true;
      removeListeners?.();
      app.destroy(true, { children: true });
    };

    async function setup() {
      const instance = new Application();
      await instance.init({
        width: CANVAS_WIDTH,
        height: CANVAS_HEIGHT,
        backgroundColor: 0x0a0d18,
        antialias: true,
      });

      await audioEngine.init();
      let bgmAvailable = false;
      try {
        await audioEngine.loadBgm(beatmap.audioSrc);
        bgmAvailable = true;
      } catch {
        // 譜面可能尚未提供音檔，改用本地計時器驅動遊戲迴圈
      }

      // 只在所有非同步工作都完成後檢查一次 disposed，
      // 避免 cleanup 在某個 await 期間觸發而漏掉銷毀
      if (disposed) {
        instance.destroy(true, { children: true });
        return;
      }

      app = instance;
      containerRef.current?.appendChild(app.canvas);

      // === 場景：背景 ===
      const bg = new Graphics();
      const stripCount = 24;
      for (let i = 0; i < stripCount; i++) {
        const t = i / (stripCount - 1);
        bg.rect(0, (i * CANVAS_HEIGHT) / stripCount, CANVAS_WIDTH, CANVAS_HEIGHT / stripCount + 1)
          .fill(lerpColor(0x1a2144, 0x0a0d18, t));
      }
      app.stage.addChild(bg);

      // 音高參考線：每個 C（八度）畫一條，玩家才有空間感
      const guides = new Container();
      for (let midi = 48; midi <= 84; midi += 12) {
        if (midi < PITCH_RANGE.MIN_MIDI || midi > PITCH_RANGE.MAX_MIDI) continue;
        const y = pitchToY(midi);
        const line = new Graphics().rect(0, y, CANVAS_WIDTH, 1).fill({ color: 0x64748b, alpha: 0.18 });
        const label = new Text({
          text: `C${midi / 12 - 1}`,
          style: { fontFamily: "system-ui", fontSize: 13, fill: 0x94a3b8, fontWeight: "600" },
          anchor: { x: 0, y: 1 },
        });
        label.alpha = 0.5;
        label.position.set(10, y - 3);
        guides.addChild(line, label);
      }
      app.stage.addChild(guides);

      // 判定線：外層光暈 + 中心亮線
      const lineGlow = new Graphics()
        .rect(JUDGMENT_LINE_X - 7, 0, 14, CANVAS_HEIGHT)
        .fill({ color: 0x38bdf8, alpha: 0.08 });
      const lineCore = new Graphics()
        .rect(JUDGMENT_LINE_X - 1, 0, 2, CANVAS_HEIGHT)
        .fill({ color: 0x7dd3fc, alpha: 0.55 });
      app.stage.addChild(lineGlow, lineCore);

      // 歌曲進度條（畫布頂端）
      const lastNote = beatmap.notes[beatmap.notes.length - 1];
      const songEndMs = lastNote ? lastNote.startTime + lastNote.duration : 0;
      const progressTrack = new Graphics()
        .rect(0, 0, CANVAS_WIDTH, 4)
        .fill({ color: 0xffffff, alpha: 0.08 });
      const progressFill = new Graphics()
        .rect(0, 0, CANVAS_WIDTH, 4)
        .fill({ color: 0x38bdf8, alpha: 0.7 });
      progressFill.scale.x = 0;
      app.stage.addChild(progressTrack, progressFill);

      // === 場景：音符 ===
      const noteLayer = new Container();
      app.stage.addChild(noteLayer);

      const noteSprites: NoteSprite[] = beatmap.notes.map((note) => {
        // 寬度以實際捲動速度換算，音符長條的尾端通過判定線的瞬間正好是音符結束時間
        const width = Math.max(30, note.duration * PX_PER_MS);
        const graphic = new Graphics()
          .roundRect(0, 0, width, NOTE_HEIGHT, NOTE_HEIGHT / 2)
          .fill(NOTE_COLOR)
          .stroke({ width: 2, color: 0x7dd3fc, alpha: 0.6 });
        graphic.pivot.set(0, NOTE_HEIGHT / 2);
        graphic.y = pitchToY(note.targetPitch);

        const glow = new Graphics()
          .roundRect(3, 3, width - 6, NOTE_HEIGHT - 6, (NOTE_HEIGHT - 6) / 2)
          .fill({ color: 0xffffff, alpha: 0.45 });
        glow.visible = false;
        graphic.addChild(glow);

        if (note.lyric) {
          const lyricText = new Text({
            text: note.lyric,
            style: { fontFamily: "system-ui", fontSize: 15, fontWeight: "700", fill: 0x082f49 },
            anchor: { x: 0, y: 0.5 },
          });
          lyricText.position.set(10, NOTE_HEIGHT / 2);
          graphic.addChild(lyricText);
        }

        noteLayer.addChild(graphic);
        return { note, graphic, glow, width, judged: false, fadeMs: NOTE_FADE_MS, coveredWeightMs: 0 };
      });

      // === 場景：特效層與游標 ===
      const fxLayer = new Container();
      app.stage.addChild(fxLayer);
      const fxItems: FxItem[] = [];

      const cursor = new Container();
      const cursorGlow = new Graphics().circle(0, 0, 26).fill({ color: 0xf6ad55, alpha: 1 });
      cursorGlow.alpha = 0.18;
      const cursorCore = new Graphics()
        .circle(0, 0, 10)
        .fill(0xfcd34d)
        .stroke({ width: 2, color: 0xffffff, alpha: 0.85 });
      cursor.addChild(cursorGlow, cursorCore);
      cursor.position.set(JUDGMENT_LINE_X, CANVAS_HEIGHT / 2);
      app.stage.addChild(cursor);

      // === 輸入 ===
      let pointerHeightRatio = 0.5;
      let isHolding = false;

      const handlePointerMove = (event: PointerEvent) => {
        const rect = instance.canvas.getBoundingClientRect();
        const relativeY = (event.clientY - rect.top) / rect.height;
        pointerHeightRatio = 1 - Math.min(1, Math.max(0, relativeY));
      };
      const handlePointerDown = () => {
        if (phaseLocal !== "playing") return;
        isHolding = true;
        audioEngine.startPlayerTone(cursorHeightToMidi(pointerHeightRatio));
      };
      // 監聽 window 而非 canvas，避免游標移出畫布放開時卡在「按住」狀態
      const handlePointerUp = () => {
        isHolding = false;
        audioEngine.stopPlayerTone();
      };
      instance.canvas.addEventListener("pointermove", handlePointerMove);
      instance.canvas.addEventListener("pointerdown", handlePointerDown);
      window.addEventListener("pointerup", handlePointerUp);

      // === 計時（支援暫停） ===
      // BGM 路徑靠 AudioContext.suspend() 凍結時鐘；本地計時路徑要自己扣掉暫停時間
      let playbackStartedAtMs = 0;
      let pausedTotalMs = 0;
      let pauseStartedAtMs = 0;

      const getSongTimeMs = () => {
        if (bgmAvailable) return audioEngine.getBgmTimeMs();
        return performance.now() - playbackStartedAtMs - pausedTotalMs;
      };

      // === 分數與判定回饋 ===
      const summary: GameSummary = {
        score: 0,
        maxCombo: 0,
        counts: { PERFECTO: 0, NICE: 0, MEH: 0, MISS: 0 },
      };
      let combo = 0;

      const spawnJudgmentFx = (judgment: Judgment, noteY: number) => {
        const { color, label } = JUDGMENT_FX[judgment];

        const ring = new Graphics().circle(0, 0, 20).stroke({ width: 4, color, alpha: 1 });
        ring.position.set(JUDGMENT_LINE_X, noteY);
        fxLayer.addChild(ring);
        fxItems.push({ node: ring, ttlMs: 420, maxMs: 420, kind: "ring" });

        const popup = new Text({
          text: label,
          style: {
            fontFamily: "system-ui",
            fontSize: 38,
            fontWeight: "900",
            fill: color,
            stroke: { color: 0x0a0d18, width: 5 },
          },
          anchor: { x: 0, y: 0.5 },
        });
        popup.position.set(JUDGMENT_LINE_X + 30, noteY - 26);
        fxLayer.addChild(popup);
        fxItems.push({ node: popup, ttlMs: 750, maxMs: 750, kind: "text" });
      };

      const registerJudgment = (judgment: Judgment, score: number, noteY: number) => {
        summary.counts[judgment] += 1;
        summary.score += score;
        combo = judgment === "MISS" ? 0 : combo + 1;
        summary.maxCombo = Math.max(summary.maxCombo, combo);
        setHud({ score: summary.score, combo });
        spawnJudgmentFx(judgment, noteY);
      };

      // === 流程控制 ===
      const runCountdown = (stepMs: number, onDone: () => void) => {
        let n = COUNTDOWN_START;
        setCountdown(n);
        phaseSet("countdown");
        countdownTimer = setInterval(() => {
          n -= 1;
          if (n <= 0) {
            if (countdownTimer) clearInterval(countdownTimer);
            countdownTimer = null;
            onDone();
          } else {
            setCountdown(n);
          }
        }, stepMs);
      };

      const begin = () => {
        if (phaseLocal !== "ready") return;
        // AudioContext 需要使用者手勢才能啟動；begin 一定由按鈕點擊觸發
        void audioEngine.resume();
        runCountdown(COUNTDOWN_STEP_MS, () => {
          playbackStartedAtMs = performance.now();
          pausedTotalMs = 0;
          if (bgmAvailable) audioEngine.playBgm(0);
          if (recordEnabledRef.current) {
            recorder.start(instance.canvas, audioEngine.getRecordingStream());
          }
          phaseSet("playing");
        });
      };

      const pause = () => {
        if (phaseLocal !== "playing") return;
        phaseSet("paused");
        isHolding = false;
        audioEngine.stopPlayerTone();
        recorder.pause();
        pauseStartedAtMs = performance.now();
        void audioEngine.pause();
      };

      const resume = () => {
        if (phaseLocal !== "paused") return;
        runCountdown(RESUME_COUNTDOWN_STEP_MS, () => {
          pausedTotalMs += performance.now() - pauseStartedAtMs;
          void audioEngine.resume();
          recorder.resume();
          phaseSet("playing");
        });
      };

      controlsRef.current = { begin, pause, resume };

      const handleKeyDown = (event: KeyboardEvent) => {
        if (event.key !== "Escape") return;
        if (phaseLocal === "playing") pause();
        else if (phaseLocal === "paused") resume();
      };
      window.addEventListener("keydown", handleKeyDown);

      // 分頁被切到背景時自動暫停，避免玩家回來時已經 Miss 一整段
      const handleVisibility = () => {
        if (document.hidden && phaseLocal === "playing") pause();
      };
      document.addEventListener("visibilitychange", handleVisibility);

      // === Game Loop ===
      app.ticker.add((ticker) => {
        // 游標與特效在任何狀態都持續動，暫停選單背後的畫面才不會像當機
        const cursorMidi = cursorHeightToMidi(pointerHeightRatio);
        cursor.y = pitchToY(cursorMidi);
        const glowTargetScale = isHolding ? 1.3 : 1;
        const glowTargetAlpha = isHolding ? 0.5 : 0.18;
        cursorGlow.scale.set(cursorGlow.scale.x + (glowTargetScale - cursorGlow.scale.x) * 0.2);
        cursorGlow.alpha += (glowTargetAlpha - cursorGlow.alpha) * 0.2;

        for (let i = fxItems.length - 1; i >= 0; i--) {
          const fx = fxItems[i];
          fx.ttlMs -= ticker.deltaMS;
          const t = Math.max(0, fx.ttlMs / fx.maxMs);
          fx.node.alpha = t;
          if (fx.kind === "ring") {
            fx.node.scale.set(1 + (1 - t) * 2.2);
          } else {
            fx.node.y -= ticker.deltaMS * 0.06;
          }
          if (fx.ttlMs <= 0) {
            fx.node.destroy();
            fxItems.splice(i, 1);
          }
        }

        if (phaseLocal !== "playing") return;

        const songTimeMs = getSongTimeMs();
        if (isHolding) audioEngine.setPlayerPitch(cursorMidi);
        if (songEndMs > 0) progressFill.scale.x = Math.min(1, songTimeMs / songEndMs);

        for (const sprite of noteSprites) {
          const x = JUDGMENT_LINE_X + (sprite.note.startTime - songTimeMs) * PX_PER_MS;
          sprite.graphic.x = x;
          sprite.graphic.visible =
            sprite.graphic.alpha > 0 && x < CANVAS_WIDTH + 40 && x + sprite.width > -40;

          if (sprite.judged) {
            sprite.fadeMs -= ticker.deltaMS;
            sprite.graphic.alpha = Math.max(0, sprite.fadeMs / NOTE_FADE_MS);
            continue;
          }

          const noteEndMs = sprite.note.startTime + sprite.note.duration;
          const noteActive = songTimeMs >= sprite.note.startTime && songTimeMs <= noteEndMs;

          if (noteActive && isHolding) {
            const weight = pitchQualityWeight(cursorMidi, sprite.note.targetPitch);
            sprite.coveredWeightMs += ticker.deltaMS * weight;
            sprite.glow.visible = weight > 0;
          } else {
            sprite.glow.visible = false;
          }

          if (songTimeMs > noteEndMs) {
            sprite.judged = true;
            sprite.glow.visible = false;
            const result = judgeCoverage(sprite.coveredWeightMs / sprite.note.duration);
            registerJudgment(result.judgment, result.score, sprite.graphic.y);
          }
        }

        if (lastNote && songTimeMs > songEndMs + 600) {
          phaseSet("ended");
          isHolding = false;
          audioEngine.stopPlayerTone();
          audioEngine.stopBgm();
          if (recorder.isActive()) {
            void recorder
              .stop()
              .then((result) => {
                setRecording({ ...result, title: beatmap.title, recordedAt: Date.now() });
              })
              .catch(() => {
                // 錄影失敗不影響結算流程
              });
          }
          endedTimeout = setTimeout(() => onFinishRef.current?.(summary), 1600);
        }
      });

      removeListeners = () => {
        instance.canvas.removeEventListener("pointermove", handlePointerMove);
        instance.canvas.removeEventListener("pointerdown", handlePointerDown);
        window.removeEventListener("pointerup", handlePointerUp);
        window.removeEventListener("keydown", handleKeyDown);
        document.removeEventListener("visibilitychange", handleVisibility);
      };

      phaseSet("ready");
    }

    setup();

    return () => {
      disposed = true;
      if (countdownTimer) clearInterval(countdownTimer);
      if (endedTimeout) clearTimeout(endedTimeout);
      controlsRef.current = null;
      recorder.discard();
      audioEngine.dispose();
      destroyApp();
    };
  }, [beatmap, resetKey]);

  const handleRestart = () => {
    setPhase("loading");
    setHud({ score: 0, combo: 0 });
    setCountdown(COUNTDOWN_START);
    setResetKey((k) => k + 1);
  };

  return (
    <div className="relative mx-auto w-full max-w-[1280px] select-none overflow-hidden rounded-2xl shadow-2xl shadow-sky-950/50">
      <div ref={containerRef} className="[&_canvas]:block [&_canvas]:h-auto [&_canvas]:w-full" />

      {/* HUD：分數 / 連擊 / 暫停鈕 */}
      {(phase === "playing" || phase === "paused" || phase === "countdown") && (
        <div className="pointer-events-none absolute inset-x-0 top-0 grid grid-cols-3 items-start px-5 py-4">
          <div className="flex flex-col items-start gap-2 justify-self-start">
            <div className="rounded-xl bg-black/40 px-4 py-2 backdrop-blur-sm">
              <p className="text-[10px] font-semibold uppercase tracking-[0.2em] text-sky-300/80">Score</p>
              <p className="text-2xl font-black tabular-nums text-white">{hud.score.toLocaleString()}</p>
            </div>
            {recordEnabled && (
              <span className="flex items-center gap-1.5 rounded-full bg-black/40 px-3 py-1 text-[11px] font-bold tracking-widest text-rose-400 backdrop-blur-sm">
                <span className="size-2 animate-pulse rounded-full bg-rose-500" />
                REC
              </span>
            )}
          </div>
          <div className="justify-self-center pt-1 text-center">
            {hud.combo > 1 && (
              <p className="text-3xl font-black text-amber-300 drop-shadow-[0_2px_8px_rgba(251,191,36,0.5)]">
                {hud.combo}
                <span className="ml-1 text-sm font-bold tracking-widest text-amber-200/80">COMBO</span>
              </p>
            )}
          </div>
          <button
            type="button"
            onClick={() => controlsRef.current?.pause()}
            className="pointer-events-auto justify-self-end rounded-xl bg-black/40 px-4 py-2 text-lg font-bold text-white backdrop-blur-sm transition hover:bg-black/60"
            aria-label="暫停（ESC）"
          >
            ⏸
          </button>
        </div>
      )}

      {/* 各狀態的覆蓋層 */}
      {phase === "loading" && (
        <Overlay>
          <p className="text-lg text-neutral-300">載入中…</p>
        </Overlay>
      )}

      {phase === "ready" && (
        <Overlay>
          <h2 className="text-4xl font-black text-white">準備好了嗎？</h2>
          <ul className="space-y-2 text-sm text-neutral-300">
            <li>🖱️ 上下移動滑鼠 — 控制音高</li>
            <li>👆 按住左鍵 — 吹奏（對準音符長條累積分數）</li>
            <li>⏸️ ESC — 隨時暫停</li>
          </ul>
          {recordingSupported && (
            <label className="flex cursor-pointer items-center gap-2.5 rounded-full bg-white/5 px-5 py-2.5 text-sm text-neutral-200 transition hover:bg-white/10">
              <input
                type="checkbox"
                checked={recordEnabled}
                onChange={(event) => setRecordEnabled(event.target.checked)}
                className="size-4 accent-rose-500"
              />
              🎥 錄製演奏影片（結算時可預覽與下載）
            </label>
          )}
          <button
            type="button"
            onClick={() => controlsRef.current?.begin()}
            className="rounded-full bg-sky-500 px-12 py-3.5 text-xl font-bold text-white shadow-lg shadow-sky-500/40 transition hover:bg-sky-400 active:scale-95"
          >
            開始演奏
          </button>
        </Overlay>
      )}

      {phase === "countdown" && (
        <div className="absolute inset-0 flex items-center justify-center bg-black/30">
          <p key={countdown} className="animate-[ping_0.7s_ease-out_reverse] text-9xl font-black text-white drop-shadow-[0_4px_24px_rgba(56,189,248,0.6)]">
            {countdown}
          </p>
        </div>
      )}

      {phase === "paused" && (
        <Overlay>
          <h2 className="text-4xl font-black text-white">已暫停</h2>
          <div className="flex flex-col gap-3">
            <button
              type="button"
              onClick={() => controlsRef.current?.resume()}
              className="rounded-full bg-sky-500 px-12 py-3 text-lg font-bold text-white shadow-lg shadow-sky-500/40 transition hover:bg-sky-400 active:scale-95"
            >
              繼續（ESC）
            </button>
            <button
              type="button"
              onClick={handleRestart}
              className="rounded-full border border-neutral-500 px-12 py-3 text-lg font-semibold text-neutral-200 transition hover:border-neutral-300 hover:text-white active:scale-95"
            >
              重新開始
            </button>
            <button
              type="button"
              onClick={() => onQuitRef.current?.()}
              className="rounded-full border border-neutral-600 px-12 py-3 text-lg font-semibold text-neutral-400 transition hover:border-neutral-400 hover:text-neutral-200 active:scale-95"
            >
              回到選曲畫面
            </button>
          </div>
        </Overlay>
      )}

      {phase === "ended" && (
        <Overlay>
          <h2 className="text-5xl font-black text-white">演奏結束！</h2>
          <p className="text-2xl font-bold tabular-nums text-sky-300">{hud.score.toLocaleString()} 分</p>
          {recordEnabled && <p className="text-sm text-rose-300">🎥 演奏影片已就緒</p>}
          <p className="text-sm text-neutral-400">正在前往結算畫面…</p>
        </Overlay>
      )}
    </div>
  );
}

function Overlay({ children }: { children: React.ReactNode }) {
  return (
    <div className="absolute inset-0 flex flex-col items-center justify-center gap-6 bg-slate-950/70 backdrop-blur-sm">
      {children}
    </div>
  );
}

/** 依 MIDI 音高換算畫面 Y 座標（音高越高，Y 越靠近頂部） */
function pitchToY(midi: number): number {
  const clamped = Math.min(PITCH_RANGE.MAX_MIDI, Math.max(PITCH_RANGE.MIN_MIDI, midi));
  const ratio = (clamped - PITCH_RANGE.MIN_MIDI) / (PITCH_RANGE.MAX_MIDI - PITCH_RANGE.MIN_MIDI);
  return CANVAS_HEIGHT - ratio * CANVAS_HEIGHT;
}

function lerpColor(from: number, to: number, t: number): number {
  const r = Math.round(((from >> 16) & 0xff) + (((to >> 16) & 0xff) - ((from >> 16) & 0xff)) * t);
  const g = Math.round(((from >> 8) & 0xff) + (((to >> 8) & 0xff) - ((from >> 8) & 0xff)) * t);
  const b = Math.round((from & 0xff) + ((to & 0xff) - (from & 0xff)) * t);
  return (r << 16) | (g << 8) | b;
}
