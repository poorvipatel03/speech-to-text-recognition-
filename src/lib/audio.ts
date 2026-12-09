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
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const slice = bytes.subarray(i, i + chunkSize);
    binary += String.fromCharCode(...slice);
  }
  return btoa(binary);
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
