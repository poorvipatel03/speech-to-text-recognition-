import React, { useMemo, useState } from 'react';
import {
  Mic,
  Pause,
  Play,
  Square,
  Save,
  Copy,
  Download,
  Trash2,
  AlertCircle,
  Wifi,
  WifiOff,
  Globe,
  Upload,
} from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import { Button } from '@/src/components/ui/Button';
import { Card, CardContent } from '@/src/components/ui/Card';
import { Modal } from '@/src/components/ui/Modal';
import { Input } from '@/src/components/ui/Input';
import { useToast } from '@/src/context/ToastContext';
import { useAuth } from '@/src/context/AuthContext';
import { useLiveTranscription } from '@/src/hooks/useLiveTranscription';
import { apiRequest, ApiError } from '@/src/lib/api';
import { decodeAudioFileTo16kWavBase64 } from '@/src/lib/audio';
import {
  countWordsAndChars,
  downloadTextFile,
  formatDuration,
  formatLanguageLabel,
  generateSrt,
} from '@/src/lib/utils';

export default function WorkspacePage() {
  const { user } = useAuth();
  const { toast } = useToast();
  const navigate = useNavigate();
  const queryClient = useQueryClient();

  const {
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
  } = useLiveTranscription({
    initialLanguage: user?.defaultLanguage || 'auto',
  });

  const [clearModalOpen, setClearModalOpen] = useState(false);
  const [saveModalOpen, setSaveModalOpen] = useState(false);
  const [saveTitle, setSaveTitle] = useState('');
  const [isSaving, setIsSaving] = useState(false);
  const [isUploadingAudio, setIsUploadingAudio] = useState(false);
  const fileInputRef = React.useRef<HTMLInputElement | null>(null);

  const finalTranscriptText = useMemo(
    () => segments.map((s) => s.text.trim()).filter(Boolean).join(' '),
    [segments]
  );

  const combinedText = useMemo(() => {
    if (!interimText.trim()) return finalTranscriptText;
    return finalTranscriptText
      ? `${finalTranscriptText} ${interimText.trim()}`
      : interimText.trim();
  }, [finalTranscriptText, interimText]);

  const { wordCount, characterCount } = useMemo(
    () => countWordsAndChars(combinedText),
    [combinedText]
  );

  const handleClearConfirm = () => {
    clearTranscript();
    setClearModalOpen(false);
    toast({ title: 'Transcript cleared', variant: 'info' });
  };

  const handleCopy = async () => {
    if (!combinedText.trim()) return;
    await navigator.clipboard.writeText(combinedText);
    toast({ title: 'Copied to clipboard', variant: 'success' });
  };

  const handleDownloadTxt = () => {
    if (!combinedText.trim()) return;
    downloadTextFile(`voxscript-${Date.now()}.txt`, combinedText);
  };

  const handleDownloadSrt = () => {
    const srt = generateSrt(segments);
    if (!srt) {
      toast({
        title: 'SRT unavailable',
        description: 'Timestamped finalized segments are required for SRT export.',
        variant: 'info',
      });
      return;
    }
    downloadTextFile(`voxscript-${Date.now()}.srt`, srt, 'application/x-subrip;charset=utf-8');
  };

  const openSaveModal = () => {
    const defaultTitle = `Session — ${new Date().toLocaleDateString('en-US', {
      month: 'short',
      day: 'numeric',
      hour: 'numeric',
      minute: '2-digit',
    })}`;
    setSaveTitle(defaultTitle);
    setSaveModalOpen(true);
  };

  const handleSaveTranscript = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!combinedText.trim()) return;
    setIsSaving(true);
    try {
      const saved = await apiRequest<{ transcription: { id: string } }>('/api/transcriptions', {
        method: 'POST',
        body: JSON.stringify({
          title: saveTitle.trim() || 'Untitled Transcript',
          content: combinedText.trim(),
          language: detectedLanguage || 'auto',
          durationSeconds: elapsedSeconds,
          status: 'COMPLETED',
          segments: segments.map((s) => ({
            text: s.text,
            startTime: s.startTime,
            endTime: s.endTime,
            isFinal: s.isFinal,
            language: s.language,
          })),
        }),
      });
      await queryClient.invalidateQueries({ queryKey: ['dashboard-stats'] });
      await queryClient.invalidateQueries({ queryKey: ['dashboard-recent'] });
      await queryClient.invalidateQueries({ queryKey: ['transcriptions'] });
      setSaveModalOpen(false);
      toast({
        title: 'Transcript saved',
        description: 'Stored in PostgreSQL history.',
        variant: 'success',
      });
      navigate(`/history/${saved.transcription.id}`);
    } catch (err) {
      toast({
        title: 'Save failed',
        description: err instanceof ApiError ? err.message : 'Unable to save transcript.',
        variant: 'error',
      });
    } finally {
      setIsSaving(false);
    }
  };

  const handleAudioFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    setIsUploadingAudio(true);
    setErrorMessage(null);
    try {
      const { wavBase64, durationSeconds } = await decodeAudioFileTo16kWavBase64(file);
      const res = await apiRequest<{
        text: string;
        language: string;
        provider: string;
        model: string;
      }>('/api/transcriptions/audio', {
        method: 'POST',
        body: JSON.stringify({
          audioBase64: wavBase64,
          mimeType: 'audio/wav',
          filename: file.name,
          languageHint,
        }),
      });

      if (!res.text?.trim()) {
        toast({
          title: 'No speech detected',
          description: 'The uploaded audio clip did not return recognizable speech.',
          variant: 'info',
        });
        return;
      }

      appendUploadedTranscript({
        text: res.text,
        language: res.language,
        durationSeconds,
        model: res.model,
      });
      toast({
        title: 'Audio transcribed',
        description: `Transcribed via ${res.provider} (${res.model}).`,
        variant: 'success',
      });
    } catch (err) {
      const msg =
        err instanceof ApiError
          ? err.message
          : err instanceof Error
            ? err.message
            : 'Unable to decode or transcribe the selected audio file.';
      setErrorMessage(msg);
      toast({ title: 'Audio transcription failed', description: msg, variant: 'error' });
    } finally {
      setIsUploadingAudio(false);
    }
  };

  const statusLabel =
    recordingState === 'recording'
      ? 'Recording live'
      : recordingState === 'paused'
        ? 'Recording paused'
        : recordingState === 'connecting'
          ? 'Connecting stream'
          : recordingState === 'stopping'
            ? 'Finalizing stream'
            : recordingState === 'error'
              ? 'Recording interrupted'
              : 'Ready to record';

  return (
    <div className="space-y-6">
      {/* Recording Control Deck */}
      <Card>
        <CardContent className="p-6">
          <div className="flex flex-col justify-between gap-6 lg:flex-row lg:items-center">
            <div className="space-y-2">
              <div className="flex flex-wrap items-center gap-3 text-xs font-medium text-slate-500 dark:text-zinc-400">
                <span className="inline-flex items-center gap-1.5 text-slate-900 dark:text-zinc-100">
                  {recordingState === 'recording' && (
                    <span className="h-2 w-2 rounded-full bg-red-600 animate-pulse" />
                  )}
                  <span>{statusLabel}</span>
                </span>
                <span aria-hidden="true">·</span>
                <span className="inline-flex items-center gap-1.5">
                  {connectionState === 'connected' ? (
                    <Wifi className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" />
                  ) : (
                    <WifiOff className="h-3.5 w-3.5 text-slate-400" />
                  )}
                  <span>
                    {connectionState === 'connected'
                      ? activeModel
                        ? `Connected (${activeModel})`
                        : 'Stream connected'
                      : connectionState === 'connecting'
                        ? 'Connecting'
                        : connectionState === 'error'
                          ? 'Stream error'
                          : 'Stream standby'}
                  </span>
                </span>
                <span aria-hidden="true">·</span>
                <span className="inline-flex items-center gap-1.5">
                  <Globe className="h-3.5 w-3.5 text-indigo-600 dark:text-indigo-400" />
                  <span>{formatLanguageLabel(detectedLanguage)}</span>
                </span>
              </div>

              <div className="flex flex-wrap items-baseline gap-4">
                <span
                  data-testid="recording-timer"
                  className="font-mono text-3xl font-semibold tracking-tight tabular-nums text-slate-900 sm:text-4xl dark:text-zinc-50"
                >
                  {formatDuration(elapsedSeconds)}
                </span>
                <select
                  value={languageHint}
                  onChange={(e) => {
                    setLanguageHint(e.target.value);
                    setDetectedLanguage(e.target.value);
                  }}
                  disabled={recordingState === 'recording' || recordingState === 'paused'}
                  aria-label="Language mode"
                  className="h-8 rounded-md border border-slate-200 bg-slate-50 px-2.5 text-xs text-slate-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 disabled:opacity-60 dark:border-zinc-800 dark:bg-zinc-950 dark:text-zinc-300"
                >
                  <option value="auto">Auto-detect (Hindi + English + Multilingual)</option>
                  <option value="hi-en">Hindi + English Code-Switching</option>
                  <option value="en">English</option>
                  <option value="hi">Hindi</option>
                </select>
              </div>
            </div>

            {/* Waveform Visualizer */}
            <div
              aria-label="Live microphone waveform"
              className="flex h-14 flex-1 items-center justify-center gap-1 rounded-lg border border-slate-100 bg-slate-50/70 px-4 lg:max-w-sm dark:border-zinc-800 dark:bg-zinc-950/60"
            >
              {waveformLevels.map((level, idx) => (
                <div
                  key={idx}
                  className="w-1.5 rounded-sm bg-indigo-600/80 transition-transform duration-75 dark:bg-indigo-400/80"
                  style={{
                    height: '36px',
                    transform: `scaleY(${level})`,
                    opacity: recordingState === 'recording' ? 0.35 + level * 0.65 : 0.2,
                  }}
                />
              ))}
            </div>

            {/* Transport Controls */}
            <div className="flex flex-wrap items-center gap-2 shrink-0">
              {recordingState === 'idle' || recordingState === 'error' ? (
                <>
                  <Button size="lg" onClick={() => void startRecording()} disabled={isUploadingAudio}>
                    <Mic className="h-4 w-4" />
                    <span>Start recording</span>
                  </Button>
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept="audio/*,.wav,.mp3,.m4a,.webm,.ogg"
                    onChange={(e) => void handleAudioFileChange(e)}
                    className="hidden"
                    aria-label="Upload audio file"
                  />
                  <Button
                    variant="outline"
                    size="lg"
                    loading={isUploadingAudio}
                    onClick={() => fileInputRef.current?.click()}
                  >
                    <Upload className="h-4 w-4" />
                    <span>Upload audio</span>
                  </Button>
                </>
              ) : (
                <>
                  {recordingState === 'recording' ? (
                    <Button variant="outline" size="lg" onClick={pauseRecording}>
                      <Pause className="h-4 w-4" />
                      <span>Pause</span>
                    </Button>
                  ) : (
                    <Button
                      size="lg"
                      onClick={resumeRecording}
                      disabled={recordingState === 'connecting' || recordingState === 'stopping'}
                    >
                      <Play className="h-4 w-4" />
                      <span>Resume</span>
                    </Button>
                  )}
                  <Button
                    variant="danger"
                    size="lg"
                    onClick={stopRecording}
                    disabled={recordingState === 'stopping'}
                  >
                    <Square className="h-4 w-4" />
                    <span>Stop</span>
                  </Button>
                </>
              )}
            </div>
          </div>

          {errorMessage && (
            <div
              role="alert"
              className="mt-4 flex items-start gap-2.5 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-xs text-red-700 dark:border-red-900/60 dark:bg-red-950/40 dark:text-red-300"
            >
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
              <span>{errorMessage}</span>
            </div>
          )}
        </CardContent>
      </Card>

      {/* Live Transcription Surface */}
      <Card>
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 px-6 py-4 dark:border-zinc-800">
          <div className="flex items-center gap-3 text-xs text-slate-500 dark:text-zinc-400">
            <span className="font-medium text-slate-700 dark:text-zinc-200">Live Transcript</span>
            <span aria-hidden="true">·</span>
            <span className="tabular-nums">{wordCount} words</span>
            <span aria-hidden="true">·</span>
            <span className="tabular-nums">{characterCount} chars</span>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <Button
              variant="outline"
              size="sm"
              onClick={handleCopy}
              disabled={!combinedText.trim()}
            >
              <Copy className="h-3.5 w-3.5" />
              <span>Copy</span>
            </Button>
            <Button
              variant="outline"
              size="sm"
              onClick={handleDownloadTxt}
              disabled={!combinedText.trim()}
            >
              <Download className="h-3.5 w-3.5" />
              <span>TXT</span>
            </Button>
            <Button
              variant="outline"
              size="sm"
              onClick={handleDownloadSrt}
              disabled={segments.length === 0}
            >
              <Download className="h-3.5 w-3.5" />
              <span>SRT</span>
            </Button>
            <Button
              variant="ghost"
              size="sm"
              onClick={() => setClearModalOpen(true)}
              disabled={!combinedText.trim() && elapsedSeconds === 0}
            >
              <Trash2 className="h-3.5 w-3.5" />
              <span>Clear</span>
            </Button>
            <Button size="sm" onClick={openSaveModal} disabled={!combinedText.trim()}>
              <Save className="h-3.5 w-3.5" />
              <span>Save transcript</span>
            </Button>
          </div>
        </div>

        <CardContent className="min-h-[360px] p-6 sm:p-8">
          {!combinedText.trim() ? (
            <div className="flex h-64 flex-col items-center justify-center text-center">
              <Mic className="h-8 w-8 text-slate-300 dark:text-zinc-700" />
              <p className="mt-3 text-sm font-medium text-slate-700 dark:text-zinc-300">
                Press Start recording and speak naturally
              </p>
              <p className="mt-1 max-w-md text-xs text-slate-500 dark:text-zinc-400">
                You can mix Hindi and English within the same sentence. Interim text appears in
                muted italics before finalizing.
              </p>
            </div>
          ) : (
            <div className="space-y-4 text-base leading-relaxed text-slate-900 dark:text-zinc-100">
              {finalTranscriptText && <p className="whitespace-pre-wrap">{finalTranscriptText}</p>}
              {interimText && (
                <p data-testid="interim-transcript" className="italic text-slate-400 dark:text-zinc-500">
                  {interimText}
                </p>
              )}
            </div>
          )}
        </CardContent>
      </Card>

      {/* Clear Confirmation Modal */}
      <Modal
        open={clearModalOpen}
        onClose={() => setClearModalOpen(false)}
        title="Clear current transcript?"
        description="This will reset the current session text and timer. Unsaved content cannot be recovered."
        footer={
          <>
            <Button variant="outline" onClick={() => setClearModalOpen(false)}>
              Cancel
            </Button>
            <Button variant="danger" onClick={handleClearConfirm}>
              Clear transcript
            </Button>
          </>
        }
      />

      {/* Save Transcript Modal */}
      <Modal
        open={saveModalOpen}
        onClose={() => setSaveModalOpen(false)}
        title="Save transcript"
        description="Give this transcription session a clear title before saving to PostgreSQL."
      >
        <form onSubmit={handleSaveTranscript} className="space-y-4">
          <Input
            label="Transcript title"
            value={saveTitle}
            onChange={(e) => setSaveTitle(e.target.value)}
            placeholder="Weekly Engineering Sync"
            required
          />
          <div className="flex justify-end gap-2 pt-2">
            <Button variant="outline" onClick={() => setSaveModalOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" loading={isSaving}>
              Save to history
            </Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
