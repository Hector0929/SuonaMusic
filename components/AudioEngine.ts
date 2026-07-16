import { midiToFrequency } from "@/lib/pitch";

/** 軟削波曲線：只加一點點邊緣感，模擬嘴唇振動的微妙「毛邊」，避免聽起來像合成器純波形 */
function createDriveCurve(amount: number): Float32Array {
  const samples = 1024;
  const curve = new Float32Array(samples);
  const normalizer = Math.tanh(amount);
  for (let i = 0; i < samples; i++) {
    const x = (i / (samples - 1)) * 2 - 1;
    curve[i] = Math.tanh(amount * x) / normalizer;
  }
  return curve;
}

/**
 * AudioEngine 負責：
 * 1. 用 OscillatorNode 產生玩家控制的長號音色，音高即時對應游標的 MIDI note
 * 2. 載入並播放 BGM（AudioBufferSourceNode，時間軸與譜面 startTime 對齊）
 * 3. 提供 masterGain 的錄音用 MediaStream，供 Recorder 錄製遊戲畫面時一併收音
 */
export class AudioEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private recordingDestination: MediaStreamAudioDestinationNode | null = null;

  private drive: WaveShaperNode | null = null;
  private toneFilter: BiquadFilterNode | null = null;
  private warmthFilter: BiquadFilterNode | null = null;
  private vibratoLfo: OscillatorNode | null = null;
  private vibratoDepth: GainNode | null = null;

  private playerOsc: OscillatorNode | null = null;
  /** 微微失諧疊加的第二音源，模擬銅管齊奏的厚度，而不是尖銳的單一波形 */
  private playerOscDetuned: OscillatorNode | null = null;
  private playerGain: GainNode | null = null;

  private bgmBuffer: AudioBuffer | null = null;
  private bgmSource: AudioBufferSourceNode | null = null;
  private bgmStartCtxTime = 0;

  async init(): Promise<void> {
    if (this.ctx) return;

    const ctx = new AudioContext();
    this.ctx = ctx;

    this.masterGain = ctx.createGain();
    this.masterGain.connect(ctx.destination);

    this.recordingDestination = ctx.createMediaStreamDestination();
    this.masterGain.connect(this.recordingDestination);

    // 長號的圓潤感來自約 900Hz 附近的溫暖共振，用很輕的 peaking boost 帶出銅管的「核心」
    this.warmthFilter = ctx.createBiquadFilter();
    this.warmthFilter.type = "peaking";
    this.warmthFilter.frequency.value = 900;
    this.warmthFilter.Q.value = 1;
    this.warmthFilter.gain.value = 4;
    this.warmthFilter.connect(this.masterGain);

    // 主要音色濾波：低通濾掉過亮的高次泛音，避免嗩吶那種尖銳感，聽起來才會圓潤厚實
    this.toneFilter = ctx.createBiquadFilter();
    this.toneFilter.type = "lowpass";
    this.toneFilter.frequency.value = 2200;
    this.toneFilter.Q.value = 1.2;
    this.toneFilter.connect(this.warmthFilter);

    // 只加極輕的軟削波，模擬嘴唇振動的細微毛邊，而不是嗩吶那種嘶啞感
    this.drive = ctx.createWaveShaper();
    this.drive.curve = createDriveCurve(1.4) as Float32Array<ArrayBuffer>;
    this.drive.oversample = "2x";
    this.drive.connect(this.toneFilter);

    this.playerGain = ctx.createGain();
    this.playerGain.gain.value = 0;
    this.playerGain.connect(this.drive);

    // 長號的顫音比嗩吶慢、也淺一些，比較接近推滑管產生的音高搖擺
    this.vibratoLfo = ctx.createOscillator();
    this.vibratoLfo.frequency.value = 5;
    this.vibratoDepth = ctx.createGain();
    this.vibratoDepth.gain.value = 10; // cents
    this.vibratoLfo.connect(this.vibratoDepth);
    this.vibratoLfo.start();
  }

  private requireContext(): AudioContext {
    if (!this.ctx) throw new Error("AudioEngine 尚未初始化，請先呼叫 init()");
    return this.ctx;
  }

  /** 開始發出玩家的長號音，初始音高為指定的 MIDI note */
  startPlayerTone(midi: number): void {
    const ctx = this.requireContext();
    if (!this.playerOsc) {
      const freq = midiToFrequency(midi);

      this.playerOsc = ctx.createOscillator();
      this.playerOsc.type = "sawtooth";
      this.playerOsc.frequency.value = freq;
      this.vibratoDepth!.connect(this.playerOsc.detune);
      this.playerOsc.connect(this.playerGain!);
      this.playerOsc.start();

      this.playerOscDetuned = ctx.createOscillator();
      this.playerOscDetuned.type = "sawtooth";
      this.playerOscDetuned.frequency.value = freq;
      this.playerOscDetuned.detune.value = 6;
      this.vibratoDepth!.connect(this.playerOscDetuned.detune);
      this.playerOscDetuned.connect(this.playerGain!);
      this.playerOscDetuned.start();
    }

    // 吹奏起音：濾波器從偏暗快速掃到目標亮度，模擬吹氣啟動的「wa」onset
    this.toneFilter!.frequency.cancelScheduledValues(ctx.currentTime);
    this.toneFilter!.frequency.setValueAtTime(800, ctx.currentTime);
    this.toneFilter!.frequency.exponentialRampToValueAtTime(2200, ctx.currentTime + 0.09);

    this.playerGain!.gain.setTargetAtTime(0.16, ctx.currentTime, 0.02);
  }

  /** 即時更新玩家音高（游標移動時每個 frame 呼叫） */
  setPlayerPitch(midi: number): void {
    if (!this.playerOsc || !this.ctx) return;
    const freq = midiToFrequency(midi);
    this.playerOsc.frequency.setTargetAtTime(freq, this.ctx.currentTime, 0.03);
    this.playerOscDetuned?.frequency.setTargetAtTime(freq, this.ctx.currentTime, 0.03);
  }

  /** 靜音玩家的長號音（放開音符時呼叫），不銷毀 oscillator 以利快速重啟 */
  stopPlayerTone(): void {
    if (!this.playerGain || !this.ctx) return;
    this.playerGain.gain.setTargetAtTime(0, this.ctx.currentTime, 0.03);
  }

  /**
   * 暫停整個音訊引擎：suspend 會凍結 AudioContext.currentTime，
   * 所以 BGM 播放進度（getBgmTimeMs）也會一併凍結，恢復後時間軸自動對齊。
   */
  async pause(): Promise<void> {
    if (this.ctx && this.ctx.state === "running") await this.ctx.suspend();
  }

  /** 恢復音訊引擎；也用於第一次啟動（AudioContext 需要使用者手勢才能離開 suspended 狀態） */
  async resume(): Promise<void> {
    if (this.ctx && this.ctx.state === "suspended") await this.ctx.resume();
  }

  async loadBgm(url: string): Promise<void> {
    const ctx = this.requireContext();
    const res = await fetch(url);
    if (!res.ok) throw new Error(`無法載入 BGM：${url}（HTTP ${res.status}）`);
    const arrayBuffer = await res.arrayBuffer();
    this.bgmBuffer = await ctx.decodeAudioData(arrayBuffer);
  }

  /** 從指定秒數開始播放 BGM */
  playBgm(offsetSeconds = 0): void {
    const ctx = this.requireContext();
    if (!this.bgmBuffer) throw new Error("尚未載入 BGM，請先呼叫 loadBgm()");

    this.bgmSource?.stop();
    this.bgmSource = ctx.createBufferSource();
    this.bgmSource.buffer = this.bgmBuffer;
    this.bgmSource.connect(this.masterGain!);
    this.bgmSource.start(0, offsetSeconds);
    this.bgmStartCtxTime = ctx.currentTime - offsetSeconds;
  }

  stopBgm(): void {
    this.bgmSource?.stop();
    this.bgmSource = null;
  }

  /** 目前 BGM 播放進度（毫秒），用於和譜面 note.startTime 對齊判定 */
  getBgmTimeMs(): number {
    if (!this.ctx) return 0;
    return (this.ctx.currentTime - this.bgmStartCtxTime) * 1000;
  }

  /** 提供給 Recorder 錄影時合併收音的音訊串流 */
  getRecordingStream(): MediaStream {
    if (!this.recordingDestination) {
      throw new Error("AudioEngine 尚未初始化，請先呼叫 init()");
    }
    return this.recordingDestination.stream;
  }

  dispose(): void {
    this.stopPlayerTone();
    this.stopBgm();
    this.playerOsc?.stop();
    this.playerOsc = null;
    this.playerOscDetuned?.stop();
    this.playerOscDetuned = null;
    this.vibratoLfo?.stop();
    this.vibratoLfo = null;
    this.ctx?.close();
    this.ctx = null;
  }
}
