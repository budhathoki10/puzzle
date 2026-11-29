import { AudioBufferSource, BufferTarget, canEncodeAudio, canEncodeVideo, CanvasSource, Mp4OutputFormat, Output } from 'mediabunny';
import { verifyReplay } from '../../engine/replay';
import type { RunRecord } from '../../shared/types';
import { drawFrame, loadReelFonts } from './drawFrame';
import { FPS, frameAt, MOVES_START_FRAME, OUTRO_FRAMES, PACES, REEL_HEIGHT, REEL_WIDTH, slideFrames, totalFrames, type Pace } from './reel';

export interface ReelOptions { pace: Pace; sound: boolean; signal: AbortSignal; onProgress: (fraction: number) => void }
export interface Reel { blob: Blob; seconds: number; hasSound: boolean; frameRate: number }
const BITRATE = 5_000_000, SAMPLE_RATE = 48_000;
const ENCODING_ERROR = 'MP4 export needs H.264 video encoding. Open this app in current Chrome or Edge on localhost or HTTPS.';
export async function supportedFrameRate(supports: (fps: number) => Promise<boolean>): Promise<number> {
  for (const fps of [FPS, 30]) if (await supports(fps)) return fps;
  throw new Error(ENCODING_ERROR);
}
/** Encode on a frame clock, without recording the screen, contacting a model, or uploading the run. */
export async function exportReel(run: RunRecord, options: ReelOptions): Promise<Reel> {
  options.signal.throwIfAborted(); verifyReplay(run);
  if (typeof VideoEncoder === 'undefined') throw new Error(ENCODING_ERROR);
  const frameRate = await supportedFrameRate(fps => canEncodeVideo('avc', { width: REEL_WIDTH, height: REEL_HEIGHT, bitrate: BITRATE, frameRate: fps }));
  const hasSound = options.sound && typeof AudioBuffer !== 'undefined' && await canEncodeAudio('aac', { numberOfChannels: 1, sampleRate: SAMPLE_RATE });
  await loadReelFonts(); options.signal.throwIfAborted();
  const canvas = document.createElement('canvas'); canvas.width = REEL_WIDTH; canvas.height = REEL_HEIGHT;
  const ctx = canvas.getContext('2d'); if (!ctx) throw new Error('Could not create the reel canvas');
  const output = new Output({ format: new Mp4OutputFormat({ fastStart: 'in-memory' }), target: new BufferTarget() });
  // Quality mode waits for every encoded frame, rather than dropping busy frames.
  const video = new CanvasSource(canvas, { codec: 'avc', bitrate: BITRATE, latencyMode: 'quality', keyFrameInterval: 1 }); output.addVideoTrack(video, { frameRate });
  const audio = hasSound ? new AudioBufferSource({ codec: 'aac', bitrate: 96000 }) : null;
  if (audio) output.addAudioTrack(audio);
  const abort = () => { void output.cancel().catch(() => {}); };
  options.signal.addEventListener('abort', abort, { once: true });
  const frames = totalFrames(run, options.pace), seconds = frames / FPS;
  const cueTimes = run.moves.map((_, index) => (MOVES_START_FRAME + index * PACES[options.pace].frames + slideFrames(options.pace) - 1) / FPS);
  const outroAt = (frames - OUTRO_FRAMES) / FPS;
  try {
    options.signal.throwIfAborted(); await output.start();
    // Interleave audio and video to keep the muxer's pending sample queues small.
    let audioUntil = 0;
    const frameStep = FPS / frameRate;
    for (let index = 0; index < frames; index += frameStep) {
      options.signal.throwIfAborted();
      if (audio && index / FPS >= audioUntil) {
        const duration = Math.min(5, seconds - audioUntil), start = audioUntil;
        const buffer = new AudioBuffer({ numberOfChannels: 1, length: Math.round(duration * SAMPLE_RATE), sampleRate: SAMPLE_RATE });
        const samples = buffer.getChannelData(0);
        const cues = cueTimes.filter(at => at >= start && at < start + duration);
        for (const at of cues) {
          const offset = Math.round((at - start) * SAMPLE_RATE), length = Math.min(Math.round(.09 * SAMPLE_RATE), samples.length - offset);
          for (let i = 0; i < length; i++) samples[offset + i] += Math.sin(i / SAMPLE_RATE * Math.PI * 2 * 620) * .16 * Math.sin(Math.PI * i / length) * Math.exp(-i / SAMPLE_RATE * 24);
        }
        if (run.status === 'Solved' && outroAt >= start && outroAt < start + duration) {
          const offset = Math.round((outroAt - start) * SAMPLE_RATE), length = Math.min(SAMPLE_RATE / 2, samples.length - offset);
          for (let i = 0; i < length; i++) {
            const t = i / SAMPLE_RATE, chord = [523.25, 659.25, 783.99].reduce((sum, hz) => sum + Math.sin(t * Math.PI * 2 * hz), 0);
            samples[offset + i] += chord * .07 * Math.sin(Math.PI * i / length) * Math.exp(-t * 5);
          }
        }
        await audio.add(buffer); audioUntil += duration;
      }
      drawFrame(ctx, run, frameAt(run, options.pace, index));
      await video.add(index / FPS, 1 / frameRate);
      if (index % 8 === 0) {
        options.onProgress(index / frames * .98);
        // Yield so progress, cancellation and the rest of the UI remain usable.
        await new Promise(resolve => setTimeout(resolve, 0));
      }
    }
    options.signal.throwIfAborted(); await output.finalize(); options.signal.throwIfAborted();
    options.onProgress(1);
    return { blob: new Blob([output.target.buffer!], { type: 'video/mp4' }), seconds, hasSound, frameRate };
  } catch (error) { await output.cancel().catch(() => {}); throw error; }
  finally { options.signal.removeEventListener('abort', abort); canvas.width = 0; canvas.height = 0; }
}
