export interface RecordingResult {
  blob: Blob;
  url: string;
}

const MIME_TYPE_CANDIDATES = [
  "video/webm;codecs=vp9,opus",
  "video/webm;codecs=vp8,opus",
  "video/webm",
];

function pickSupportedMimeType(): string | undefined {
  return MIME_TYPE_CANDIDATES.find((type) => MediaRecorder.isTypeSupported(type));
}

/**
 * 錄製遊戲畫面（canvas）+ 音訊（BGM 與玩家長號音，來自 AudioEngine.getRecordingStream）。
 * 生命週期跟著單次演奏走：start →（pause/resume 跟隨遊戲暫停）→ stop 產出影片，
 * 或 discard 直接丟棄（重新開始/中途退出時）。
 */
export class GameRecorder {
  private mediaRecorder: MediaRecorder | null = null;
  private chunks: Blob[] = [];
  private stream: MediaStream | null = null;

  start(canvas: HTMLCanvasElement, audioStream?: MediaStream, fps = 30): void {
    this.discard();

    const canvasStream = canvas.captureStream(fps);
    const tracks: MediaStreamTrack[] = [...canvasStream.getVideoTracks()];
    if (audioStream) {
      tracks.push(...audioStream.getAudioTracks());
    }
    this.stream = new MediaStream(tracks);

    const mimeType = pickSupportedMimeType();
    this.mediaRecorder = new MediaRecorder(
      this.stream,
      mimeType ? { mimeType } : undefined
    );
    this.chunks = [];

    this.mediaRecorder.ondataavailable = (event) => {
      if (event.data.size > 0) this.chunks.push(event.data);
    };

    this.mediaRecorder.start();
  }

  /** 錄製中或暫停中（尚未 stop/discard） */
  isActive(): boolean {
    return !!this.mediaRecorder && this.mediaRecorder.state !== "inactive";
  }

  /** 遊戲暫停時同步暫停錄影，影片裡不會出現暫停選單的等待片段 */
  pause(): void {
    if (this.mediaRecorder?.state === "recording") this.mediaRecorder.pause();
  }

  resume(): void {
    if (this.mediaRecorder?.state === "paused") this.mediaRecorder.resume();
  }

  stop(): Promise<RecordingResult> {
    return new Promise((resolve, reject) => {
      const recorder = this.mediaRecorder;
      if (!recorder || recorder.state === "inactive") {
        reject(new Error("尚未開始錄製"));
        return;
      }

      recorder.onstop = () => {
        const blob = new Blob(this.chunks, {
          type: recorder.mimeType || "video/webm",
        });
        const url = URL.createObjectURL(blob);
        this.releaseStream();
        this.mediaRecorder = null;
        this.chunks = [];
        resolve({ blob, url });
      };

      recorder.stop();
    });
  }

  /** 丟棄目前的錄製內容（不產出影片），用於重新開始或中途退出 */
  discard(): void {
    if (this.mediaRecorder && this.mediaRecorder.state !== "inactive") {
      this.mediaRecorder.onstop = null;
      this.mediaRecorder.ondataavailable = null;
      this.mediaRecorder.stop();
    }
    this.mediaRecorder = null;
    this.chunks = [];
    this.releaseStream();
  }

  private releaseStream(): void {
    this.stream?.getTracks().forEach((track) => track.stop());
    this.stream = null;
  }
}
