import { useCallback, useEffect, useRef, useState } from 'react';
import { getMemoryAccessToken } from '@/src/lib/api';
import { attachPcmCaptureNode, downsampleFloat32, float32ToPcm16Base64 } from '@/src/lib/audio';
import type {
  ConnectionState,
  RecordingState,
  TranscriptSegment,
  WsClientMessage,
  WsServerMessage,
} from '@/src/types';

export interface UseLiveTranscriptionOptions {
  initialLanguage?: string;
}

export function useLiveTranscription(options?: UseLiveTranscriptionOptions) {
  const [recordingState, setRecordingState] = useState<RecordingState>('idle');
  const [connectionState, setConnectionState] = useState<ConnectionState>('disconnected');
  const [elapsedSeconds, setElapsedSeconds] = useState(0);
  const [segments, setSegments] = useState<TranscriptSegment[]>([]);
  const [interimText, setInterimText] = useState('');
  const [detectedLanguage, setDetectedLanguage] = useState<string>(
    options?.initialLanguage || 'auto'
  );
  const [languageHint, setLanguageHint] = useState<string>(options?.initialLanguage || 'auto');
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [activeModel, setActiveModel] = useState<string | null>(null);
  const [waveformLevels, setWaveformLevels] = useState<number[]>(() => Array(32).fill(0.08));

  const wsRef = useRef<WebSocket | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const analyserRef = useRef<AnalyserNode | null>(null);
  const detachNodeRef = useRef<(() => void) | null>(null);
  const timerRef = useRef<number | null>(null);
  const animFrameRef = useRef<number | null>(null);
  const recordingStateRef = useRef<RecordingState>('idle');
  const languageHintRef = useRef<string>(languageHint);

  useEffect(() => {
    recordingStateRef.current = recordingState;
  }, [recordingState]);

  useEffect(() => {
    languageHintRef.current = languageHint;
  }, [languageHint]);

  const stopWaveformAndTimer = useCallback(() => {
    if (animFrameRef.current !== null) {
      cancelAnimationFrame(animFrameRef.current);
      animFrameRef.current = null;
    }
    if (timerRef.current !== null) {
      window.clearInterval(timerRef.current);
      timerRef.current = null;
    }
    setWaveformLevels(Array(32).fill(0.08));
  }, []);

  const stopAudioCapture = useCallback(() => {
    stopWaveformAndTimer();
    if (detachNodeRef.current) {
      detachNodeRef.current();
      detachNodeRef.current = null;
    }
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((track) => track.stop());
      streamRef.current = null;
    }
    if (audioCtxRef.current && audioCtxRef.current.state !== 'closed') {
      void audioCtxRef.current.close().catch(() => {});
      audioCtxRef.current = null;
    }
    analyserRef.current = null;
  }, [stopWaveformAndTimer]);

  const closeWebSocket = useCallback(() => {
    if (wsRef.current) {
      const ws = wsRef.current;
      wsRef.current = null;
      ws.onopen = null;
      ws.onmessage = null;
      ws.onerror = null;
      ws.onclose = null;
      if (ws.readyState === WebSocket.OPEN || ws.readyState === WebSocket.CONNECTING) {
        ws.close(1000, 'Client stopped session');
      }
    }
  }, []);

  useEffect(() => {
    return () => {
      stopAudioCapture();
      closeWebSocket();
    };
  }, [stopAudioCapture, closeWebSocket]);

  const sendWsMessage = useCallback((msg: WsClientMessage) => {
    const ws = wsRef.current;
    if (ws && ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify(msg));
    }
  }, []);

  const startWaveformLoop = useCallback(() => {
    const analyser = analyserRef.current;
    if (!analyser) return;
    const freqData = new Uint8Array(analyser.frequencyBinCount);

    const tick = () => {
      if (!analyserRef.current) return;
      analyser.getByteFrequencyData(freqData);
      const bars = 32;
      const step = Math.max(1, Math.floor(freqData.length / bars));
      const next: number[] = [];
      for (let i = 0; i < bars; i++) {
        const val = freqData[i * step] ?? 0;
        next.push(Math.max(0.08, Math.min(1, val / 200)));
      }
      setWaveformLevels(next);
      animFrameRef.current = requestAnimationFrame(tick);
    };
    animFrameRef.current = requestAnimationFrame(tick);
  }, []);

  const startTimer = useCallback(() => {
    if (timerRef.current !== null) window.clearInterval(timerRef.current);
    timerRef.current = window.setInterval(() => {
      setElapsedSeconds((prev) => prev + 1);
    }, 1000);
  }, []);

  const startRecording = useCallback(async () => {
    setErrorMessage(null);

    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      setErrorMessage('Microphone capture is not supported in this browser.');
      setRecordingState('error');
      return;
    }

    setRecordingState('connecting');
    setConnectionState('connecting');

    let stream: MediaStream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          channelCount: 1,
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
        },
      });
      streamRef.current = stream;
    } catch (err) {
      const msg =
        err instanceof DOMException && err.name === 'NotAllowedError'
          ? 'Microphone permission denied. Allow microphone access in your browser settings and try again.'
          : err instanceof Error
            ? err.message
            : 'Unable to access microphone.';
      setErrorMessage(msg);
      setRecordingState('error');
      setConnectionState('error');
      return;
    }

    try {
      const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      const token = getMemoryAccessToken();
      const wsUrl = new URL(`${protocol}//${window.location.host}/ws/transcribe`);
      if (token) {
        wsUrl.searchParams.set('token', token);
      }

      const ws = new WebSocket(wsUrl.toString());
      wsRef.current = ws;

      await new Promise<void>((resolve, reject) => {
        const timeout = window.setTimeout(() => {
          reject(new Error('WebSocket connection timed out.'));
        }, 10_000);

        ws.onopen = () => {
          window.clearTimeout(timeout);
          resolve();
        };
        ws.onerror = () => {
          window.clearTimeout(timeout);
          reject(new Error('Unable to establish WebSocket connection to transcription server.'));
        };
      });

      ws.onmessage = (event) => {
        let msg: WsServerMessage;
        try {
          msg = JSON.parse(event.data) as WsServerMessage;
        } catch {
          return;
        }

        switch (msg.type) {
          case 'connection.status':
            setConnectionState(msg.status === 'connected' ? 'connected' : 'error');
            if (msg.model) setActiveModel(msg.model);
            break;

          case 'recording.started':
            setRecordingState('recording');
            setActiveModel(msg.model);
            startWaveformLoop();
            startTimer();
            break;

          case 'recording.paused':
            setRecordingState('paused');
            stopWaveformAndTimer();
            break;

          case 'recording.resumed':
            setRecordingState('recording');
            startWaveformLoop();
            startTimer();
            break;

          case 'transcription.interim':
            setInterimText(msg.text);
            if (msg.language) setDetectedLanguage(msg.language);
            break;

          case 'transcription.final':
            setInterimText('');
            if (msg.language) setDetectedLanguage(msg.language);
            setSegments((prev) => {
              if (prev.some((s) => s.id === msg.segmentId)) return prev;
              return [
                ...prev,
                {
                  id: msg.segmentId,
                  text: msg.text,
                  startTime: msg.startTime,
                  endTime: msg.endTime,
                  isFinal: true,
                  language: msg.language,
                },
              ];
            });
            break;

          case 'recording.completed':
            stopAudioCapture();
            closeWebSocket();
            setRecordingState('idle');
            setConnectionState('disconnected');
            setInterimText('');
            break;

          case 'recording.error':
            setErrorMessage(msg.message);
            if (!msg.recoverable) {
              stopAudioCapture();
              closeWebSocket();
              setRecordingState('error');
              setConnectionState('error');
            }
            break;
        }
      };

      ws.onclose = (event) => {
        if (
          recordingStateRef.current === 'recording' ||
          recordingStateRef.current === 'paused' ||
          recordingStateRef.current === 'connecting'
        ) {
          stopAudioCapture();
          setRecordingState('error');
          setConnectionState('disconnected');
          if (event.code !== 1000) {
            setErrorMessage(
              'Live transcription connection closed unexpectedly. Your captured text remains preserved.'
            );
          }
        }
      };

      const audioCtx = new AudioContext({ sampleRate: 16000 });
      audioCtxRef.current = audioCtx;
      if (audioCtx.state === 'suspended') {
        await audioCtx.resume();
      }
      const source = audioCtx.createMediaStreamSource(stream);
      const analyser = audioCtx.createAnalyser();
      analyser.fftSize = 128;
      source.connect(analyser);
      analyserRef.current = analyser;

      const detach = await attachPcmCaptureNode(audioCtx, source, (samples) => {
        if (recordingStateRef.current !== 'recording') return;
        const resampled = downsampleFloat32(samples, audioCtx.sampleRate, 16000);
        const base64 = float32ToPcm16Base64(resampled);
        sendWsMessage({
          type: 'audio.chunk',
          audio: base64,
          timestampMs: Date.now(),
        });
      });
      detachNodeRef.current = detach;

      sendWsMessage({
        type: 'session.start',
        languageHint: languageHintRef.current,
      });
    } catch (err) {
      stopAudioCapture();
      closeWebSocket();
      setErrorMessage(
        err instanceof Error ? err.message : 'Failed to initialize streaming transcription.'
      );
      setRecordingState('error');
      setConnectionState('error');
    }
  }, [
    closeWebSocket,
    sendWsMessage,
    startTimer,
    startWaveformLoop,
    stopAudioCapture,
    stopWaveformAndTimer,
  ]);

  const pauseRecording = useCallback(() => {
    if (recordingState !== 'recording') return;
    sendWsMessage({ type: 'session.pause' });
    stopWaveformAndTimer();
    setRecordingState('paused');
  }, [recordingState, sendWsMessage, stopWaveformAndTimer]);

  const resumeRecording = useCallback(() => {
    if (recordingState !== 'paused') return;
    sendWsMessage({ type: 'session.resume' });
    startWaveformLoop();
    startTimer();
    setRecordingState('recording');
  }, [recordingState, sendWsMessage, startTimer, startWaveformLoop]);

  const stopRecording = useCallback(() => {
    if (recordingState === 'idle') return;
    stopAudioCapture();
    if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
      setRecordingState('stopping');
      sendWsMessage({ type: 'session.stop' });
      window.setTimeout(() => {
        if (recordingStateRef.current === 'stopping') {
          closeWebSocket();
          setRecordingState('idle');
          setConnectionState('disconnected');
        }
      }, 1500);
    } else {
      closeWebSocket();
      setRecordingState('idle');
      setConnectionState('disconnected');
    }
  }, [closeWebSocket, recordingState, sendWsMessage, stopAudioCapture]);

  const clearTranscript = useCallback(() => {
    setSegments([]);
    setInterimText('');
    setElapsedSeconds(0);
    setErrorMessage(null);
  }, []);

  const appendUploadedTranscript = useCallback(
    (payload: { text: string; language: string; durationSeconds: number; model?: string }) => {
      setErrorMessage(null);
      setInterimText('');
      if (payload.language) setDetectedLanguage(payload.language);
      if (payload.model) setActiveModel(payload.model);
      setElapsedSeconds((prev) => prev + payload.durationSeconds);
      setSegments((prev) => {
        const lastEnd = prev.length > 0 ? (prev[prev.length - 1]?.endTime ?? 0) : 0;
        return [
          ...prev,
          {
            id: typeof crypto !== 'undefined' && crypto.randomUUID ? crypto.randomUUID() : `up-${Date.now()}`,
            text: payload.text.trim(),
            startTime: lastEnd,
            endTime: Number((lastEnd + payload.durationSeconds).toFixed(2)),
            isFinal: true,
            language: payload.language || 'auto',
          },
        ];
      });
    },
    []
  );

  return {
    recordingState,
    connectionState,
    elapsedSeconds,
    segments,
    interimText,
    detectedLanguage,
    languageHint,
    activeModel,
    errorMessage,
    waveformLevels,
    setLanguageHint,
    setDetectedLanguage,
    setErrorMessage,
    startRecording,
    pauseRecording,
    resumeRecording,
    stopRecording,
    clearTranscript,
    appendUploadedTranscript,
  };
}
