export const TARGET_SAMPLE_RATE = 16000;

/**
 * Downsamples Float32 audio samples from `inputSampleRate` to `targetSampleRate` (16 kHz)
 * using linear interpolation so hardware devices locked to 44.1 kHz or 48 kHz produce
 * clean 16 kHz PCM streams.
 */
export function downsampleFloat32(
  input: Float32Array,
  inputSampleRate: number,
  targetSampleRate = TARGET_SAMPLE_RATE
): Float32Array {
  if (inputSampleRate === targetSampleRate) {
    return input;
  }
  const ratio = inputSampleRate / targetSampleRate;
  const outputLength = Math.max(1, Math.round(input.length / ratio));
  const output = new Float32Array(outputLength);

  for (let i = 0; i < outputLength; i++) {
    const position = i * ratio;
    const index = Math.floor(position);
    const frac = position - index;
    const sampleA = input[index] ?? 0;
    const sampleB = input[Math.min(index + 1, input.length - 1)] ?? sampleA;
    output[i] = sampleA + (sampleB - sampleA) * frac;
  }

  return output;
}

/**
 * Encodes Float32 [-1, 1] mono samples to 16-bit signed little-endian PCM base64.
 */
export function float32ToPcm16Base64(samples: Float32Array): string {
  const buffer = new ArrayBuffer(samples.length * 2);
  const view = new DataView(buffer);

  for (let i = 0; i < samples.length; i++) {
    const clamped = Math.max(-1, Math.min(1, samples[i] ?? 0));
    const int16 = clamped < 0 ? clamped * 0x8000 : clamped * 0x7fff;
    view.setInt16(i * 2, int16, true);
  }

  const bytes = new Uint8Array(buffer);
  return uint8ToBase64(bytes);
}

function uint8ToBase64(bytes: Uint8Array): string {
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const slice = bytes.subarray(i, i + chunkSize);
    binary += String.fromCharCode(...slice);
  }
  return btoa(binary);
}

/**
 * Decodes an uploaded audio file (.wav, .mp3, .m4a, .webm, .ogg) in the browser
 * and encodes a 16 kHz mono 16-bit PCM WAV payload ready for server-side transcription.
 */
export async function decodeAudioFileTo16kWavBase64(
  file: File
): Promise<{ wavBase64: string; durationSeconds: number }> {
  const arrayBuffer = await file.arrayBuffer();
  const audioCtx = new AudioContext();
  try {
    const decoded = await audioCtx.decodeAudioData(arrayBuffer);
    const channelCount = decoded.numberOfChannels;
    const length = decoded.length;
    const mono = new Float32Array(length);

    for (let ch = 0; ch < channelCount; ch++) {
      const channelData = decoded.getChannelData(ch);
      for (let i = 0; i < length; i++) {
        mono[i] = (mono[i] ?? 0) + (channelData[i] ?? 0) / channelCount;
      }
    }

    const resampled = downsampleFloat32(mono, decoded.sampleRate, TARGET_SAMPLE_RATE);
    const pcmByteLength = resampled.length * 2;
    const wavBuffer = new ArrayBuffer(44 + pcmByteLength);
    const view = new DataView(wavBuffer);

    const writeAscii = (offset: number, str: string) => {
      for (let i = 0; i < str.length; i++) {
        view.setUint8(offset + i, str.charCodeAt(i));
      }
    };

    writeAscii(0, 'RIFF');
    view.setUint32(4, 36 + pcmByteLength, true);
    writeAscii(8, 'WAVE');
    writeAscii(12, 'fmt ');
    view.setUint32(16, 16, true);
    view.setUint16(20, 1, true);
    view.setUint16(22, 1, true);
    view.setUint32(24, TARGET_SAMPLE_RATE, true);
    view.setUint32(28, TARGET_SAMPLE_RATE * 2, true);
    view.setUint16(32, 2, true);
    view.setUint16(34, 16, true);
    writeAscii(36, 'data');
    view.setUint32(40, pcmByteLength, true);

    for (let i = 0; i < resampled.length; i++) {
      const clamped = Math.max(-1, Math.min(1, resampled[i] ?? 0));
      const int16 = clamped < 0 ? clamped * 0x8000 : clamped * 0x7fff;
      view.setInt16(44 + i * 2, int16, true);
    }

    return {
      wavBase64: uint8ToBase64(new Uint8Array(wavBuffer)),
      durationSeconds: Math.max(1, Math.round(decoded.duration)),
    };
  } finally {
    if (audioCtx.state !== 'closed') {
      await audioCtx.close().catch(() => {});
    }
  }
}

const WORKLET_PROCESSOR_CODE = `
class VoxScriptPcmProcessor extends AudioWorkletProcessor {
  constructor() {
    super();
    this._buffer = [];
    this._chunkSize = 2048;
  }
  process(inputs) {
    const input = inputs[0];
    if (input && input[0] && input[0].length > 0) {
      const channel = input[0];
      for (let i = 0; i < channel.length; i++) {
        this._buffer.push(channel[i]);
      }
      if (this._buffer.length >= this._chunkSize) {
        const chunk = new Float32Array(this._buffer.splice(0, this._chunkSize));
        this.port.postMessage(chunk, [chunk.buffer]);
      }
    }
    return true;
  }
}
registerProcessor('voxscript-pcm-processor', VoxScriptPcmProcessor);
`;

export async function attachPcmCaptureNode(
  audioCtx: AudioContext,
  source: MediaStreamAudioSourceNode,
  onSamples: (samples: Float32Array) => void
): Promise<() => void> {
  if (typeof AudioWorkletNode !== 'undefined' && audioCtx.audioWorklet) {
    try {
      const blob = new Blob([WORKLET_PROCESSOR_CODE], { type: 'application/javascript' });
      const blobUrl = URL.createObjectURL(blob);
      try {
        await audioCtx.audioWorklet.addModule(blobUrl);
      } finally {
        URL.revokeObjectURL(blobUrl);
      }

      const workletNode = new AudioWorkletNode(audioCtx, 'voxscript-pcm-processor');
      workletNode.port.onmessage = (event: MessageEvent<Float32Array>) => {
        if (event.data && event.data.length > 0) {
          onSamples(event.data);
        }
      };
      source.connect(workletNode);
      workletNode.connect(audioCtx.destination);

      return () => {
        workletNode.port.onmessage = null;
        try {
          source.disconnect(workletNode);
          workletNode.disconnect();
        } catch {
          // ignore disconnect errors on teardown
        }
      };
    } catch {
      // Fall back to ScriptProcessorNode below if AudioWorklet is blocked by CSP/environment
    }
  }

  const processor = audioCtx.createScriptProcessor(4096, 1, 1);
  processor.onaudioprocess = (event: AudioProcessingEvent) => {
    const channelData = event.inputBuffer.getChannelData(0);
    onSamples(new Float32Array(channelData));
  };
  source.connect(processor);
  processor.connect(audioCtx.destination);

  return () => {
    processor.onaudioprocess = null;
    try {
      source.disconnect(processor);
      processor.disconnect();
    } catch {
      // ignore disconnect errors on teardown
    }
  };
}
