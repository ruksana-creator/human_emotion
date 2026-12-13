import { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  Camera,
  CameraOff,
  Loader2,
  ScanFace,
  Upload,
} from 'lucide-react';
import { BoundingBoxOverlay } from './components/BoundingBoxOverlay.tsx';
import { EmotionAnalyticsDashboard } from './components/EmotionAnalyticsDashboard.tsx';
import { EmotionProbabilityBars } from './components/EmotionProbabilityBars.tsx';
import {
  FER_EMOTIONS,
  type EmotionAnalysisResponse,
  type EmotionLabel,
  type SessionHistoryItem,
} from './types/emotion.ts';

type InputMode = 'upload' | 'webcam';

interface SamplePortrait {
  id: string;
  label: string;
  url: string;
}

const SAMPLE_PORTRAITS: SamplePortrait[] = [
  {
    id: 'happy',
    label: 'Happy Portrait',
    url: '/src/assets/images/sample_happy_portrait_1797148122862.jpg',
  },
  {
    id: 'surprise',
    label: 'Surprise Portrait',
    url: '/src/assets/images/sample_surprised_portrait_1797148124320.jpg',
  },
  {
    id: 'neutral',
    label: 'Neutral Portrait',
    url: '/src/assets/images/sample_neutral_portrait_1797148125251.jpg',
  },
];

const MAX_FILE_BYTES = 5 * 1024 * 1024;
const ALLOWED_MIME_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp']);
const STORAGE_KEY = 'fer_session_analytics_v1';

function createEmptyCounts(): Record<EmotionLabel, number> {
  return {
    Angry: 0,
    Disgust: 0,
    Fear: 0,
    Happy: 0,
    Neutral: 0,
    Sad: 0,
    Surprise: 0,
  };
}

function loadSavedAnalytics(): {
  counts: Record<EmotionLabel, number>;
  history: SessionHistoryItem[];
} {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return { counts: createEmptyCounts(), history: [] };
    const parsed = JSON.parse(raw) as {
      counts?: Partial<Record<EmotionLabel, number>>;
      history?: SessionHistoryItem[];
    };
    const counts = createEmptyCounts();
    for (const label of FER_EMOTIONS) {
      counts[label] = Number(parsed.counts?.[label] ?? 0) || 0;
    }
    const history = Array.isArray(parsed.history) ? parsed.history.slice(0, 30) : [];
    return { counts, history };
  } catch {
    return { counts: createEmptyCounts(), history: [] };
  }
}

async function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        resolve(reader.result);
      } else {
        reject(new Error('Failed to read image data.'));
      }
    };
    reader.onerror = () => reject(new Error('Failed to read image file.'));
    reader.readAsDataURL(blob);
  });
}

export default function App() {
  const [mode, setMode] = useState<InputMode>('upload');
  const [previewUrl, setPreviewUrl] = useState<string>(SAMPLE_PORTRAITS[0].url);
  const [pendingDataUrl, setPendingDataUrl] = useState<string | null>(null);
  const [activeSampleId, setActiveSampleId] = useState<string | null>(SAMPLE_PORTRAITS[0].id);
  const [imageLoadError, setImageLoadError] = useState<boolean>(false);

  const [isAnalyzing, setIsAnalyzing] = useState<boolean>(false);
  const [analysis, setAnalysis] = useState<EmotionAnalysisResponse | null>(null);
  const [selectedFaceIndex, setSelectedFaceIndex] = useState<number>(0);
  const [errorBanner, setErrorBanner] = useState<string | null>(null);
  const [isDragging, setIsDragging] = useState<boolean>(false);

  // Webcam state
  const [webcamActive, setWebcamActive] = useState<boolean>(false);
  const [autoStream, setAutoStream] = useState<boolean>(true);
  const [webcamBusy, setWebcamBusy] = useState<boolean>(false);
  const [webcamFaces, setWebcamFaces] = useState<EmotionAnalysisResponse['faces']>([]);

  // Session analytics
  const [initialAnalytics] = useState(() => loadSavedAnalytics());
  const [counts, setCounts] = useState<Record<EmotionLabel, number>>(initialAnalytics.counts);
  const [history, setHistory] = useState<SessionHistoryItem[]>(initialAnalytics.history);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const captureCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const webcamBusyRef = useRef<boolean>(false);
  const initialDemoRanRef = useRef<boolean>(false);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify({ counts, history }));
    } catch {
      // Ignore storage quota errors
    }
  }, [counts, history]);

  const recordPrediction = useCallback(
    (result: EmotionAnalysisResponse, source: SessionHistoryItem['source']) => {
      if (!result.faceDetected || !result.primaryResult) return;
      const primary = result.primaryResult;

      setCounts((prev) => ({
        ...prev,
        [primary.emotion]: (prev[primary.emotion] || 0) + 1,
      }));

      const item: SessionHistoryItem = {
        id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        source,
        emotion: primary.emotion,
        confidence: primary.confidence,
        timestamp: result.analyzedAt || new Date().toISOString(),
        cues: primary.cues,
      };
      setHistory((prev) => [item, ...prev].slice(0, 30));
    },
    []
  );

  const runEmotionAnalysis = useCallback(
    async (imageDataUrl: string, source: SessionHistoryItem['source']) => {
      setIsAnalyzing(true);
      setErrorBanner(null);

      try {
        const res = await fetch('/api/analyze', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ image: imageDataUrl }),
        });

        const contentType = res.headers.get('content-type') || '';
        if (!contentType.includes('application/json')) {
          throw new Error(`Unexpected server response (${res.status}).`);
        }

        const payload = (await res.json()) as EmotionAnalysisResponse & { error?: string };
        if (!res.ok) {
          throw new Error(payload.error || `Analysis failed with status ${res.status}.`);
        }

        setAnalysis(payload);
        setSelectedFaceIndex(0);
        if (source === 'webcam') {
          setWebcamFaces(payload.faces || []);
        }
        recordPrediction(payload, source);
      } catch (err) {
        const message = err instanceof Error ? err.message : 'Unable to analyze facial expression.';
        setErrorBanner(message);
      } finally {
        setIsAnalyzing(false);
      }
    },
    [recordPrediction]
  );

  const analyzeSamplePortrait = useCallback(
    async (sample: SamplePortrait) => {
      setMode('upload');
      setActiveSampleId(sample.id);
      setPreviewUrl(sample.url);
      setImageLoadError(false);
      setErrorBanner(null);

      try {
        const response = await fetch(sample.url);
        if (!response.ok) {
          throw new Error('Could not load sample portrait image.');
        }
        const blob = await response.blob();
        const dataUrl = await blobToDataUrl(blob);
        setPendingDataUrl(dataUrl);
        await runEmotionAnalysis(dataUrl, 'sample');
      } catch (err) {
        const message = err instanceof Error ? err.message : 'Unable to load sample portrait.';
        setErrorBanner(message);
      }
    },
    [runEmotionAnalysis]
  );

  // Run initial sample analysis so results are immediately visible on first visit
  useEffect(() => {
    if (initialDemoRanRef.current) return;
    initialDemoRanRef.current = true;

    fetch('/api/health')
      .then((res) => res.json())
      .then((data: { model_loaded?: boolean }) => {
        if (data.model_loaded) {
          void analyzeSamplePortrait(SAMPLE_PORTRAITS[0]);
        }
      })
      .catch(() => {
        // Keep ready state if health check fails
      });
  }, [analyzeSamplePortrait]);

  const handleFileSelected = useCallback(
    async (file: File) => {
      setErrorBanner(null);
      if (!ALLOWED_MIME_TYPES.has(file.type)) {
        setErrorBanner('Unsupported file format. Please choose a JPG, PNG, or WEBP image.');
        return;
      }
      if (file.size > MAX_FILE_BYTES) {
        setErrorBanner('Image exceeds the 5 MB size limit.');
        return;
      }

      setMode('upload');
      setActiveSampleId(null);
      setImageLoadError(false);

      try {
        const dataUrl = await blobToDataUrl(file);
        setPreviewUrl(dataUrl);
        setPendingDataUrl(dataUrl);
        await runEmotionAnalysis(dataUrl, 'upload');
      } catch (err) {
        const message = err instanceof Error ? err.message : 'Unable to read selected file.';
        setErrorBanner(message);
      }
    },
    [runEmotionAnalysis]
  );

  const handleManualReanalyze = useCallback(async () => {
    if (pendingDataUrl) {
      await runEmotionAnalysis(pendingDataUrl, activeSampleId ? 'sample' : 'upload');
      return;
    }
    const sample = SAMPLE_PORTRAITS.find((s) => s.id === activeSampleId) || SAMPLE_PORTRAITS[0];
    await analyzeSamplePortrait(sample);
  }, [activeSampleId, analyzeSamplePortrait, pendingDataUrl, runEmotionAnalysis]);

  const stopWebcam = useCallback(() => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((track) => track.stop());
      streamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
    setWebcamActive(false);
    setWebcamBusy(false);
    webcamBusyRef.current = false;
    setWebcamFaces([]);
  }, []);

  const captureAndAnalyzeWebcamFrame = useCallback(async () => {
    const video = videoRef.current;
    if (!video || !streamRef.current || webcamBusyRef.current || video.videoWidth === 0) {
      return;
    }

    webcamBusyRef.current = true;
    setWebcamBusy(true);
    setErrorBanner(null);

    try {
      if (!captureCanvasRef.current) {
        captureCanvasRef.current = document.createElement('canvas');
      }
      const canvas = captureCanvasRef.current;
      canvas.width = video.videoWidth;
      canvas.height = video.videoHeight;
      const ctx = canvas.getContext('2d');
      if (!ctx) throw new Error('Unable to capture webcam frame.');

      ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
      const dataUrl = canvas.toDataURL('image/jpeg', 0.85);

      const res = await fetch('/api/analyze', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ image: dataUrl }),
      });

      const contentType = res.headers.get('content-type') || '';
      if (!contentType.includes('application/json')) {
        throw new Error(`Unexpected server response (${res.status}).`);
      }

      const payload = (await res.json()) as EmotionAnalysisResponse & { error?: string };
      if (!res.ok) {
        throw new Error(payload.error || 'Webcam analysis failed.');
      }

      setAnalysis(payload);
      setSelectedFaceIndex(0);
      setWebcamFaces(payload.faces || []);
      recordPrediction(payload, 'webcam');
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Webcam analysis error.';
      setErrorBanner(message);
    } finally {
      webcamBusyRef.current = false;
      setWebcamBusy(false);
    }
  }, [recordPrediction]);

  const startWebcam = useCallback(async () => {
    setErrorBanner(null);
    if (!navigator.mediaDevices?.getUserMedia) {
      setErrorBanner('Camera access is not supported in this browser.');
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: 'user', width: { ideal: 640 }, height: { ideal: 480 } },
        audio: false,
      });
      streamRef.current = stream;
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        await videoRef.current.play();
      }
      setWebcamActive(true);
      setWebcamFaces([]);
      window.setTimeout(() => {
        void captureAndAnalyzeWebcamFrame();
      }, 350);
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Permission denied.';
      setErrorBanner(`Unable to access webcam: ${message}`);
    }
  }, [captureAndAnalyzeWebcamFrame]);

  useEffect(() => {
    if (!webcamActive || !autoStream) return;
    const timer = window.setInterval(() => {
      void captureAndAnalyzeWebcamFrame();
    }, 2200);
    return () => window.clearInterval(timer);
  }, [webcamActive, autoStream, captureAndAnalyzeWebcamFrame]);

  useEffect(() => {
    return () => {
      if (streamRef.current) {
        streamRef.current.getTracks().forEach((track) => track.stop());
      }
    };
  }, []);

  const handleModeChange = (nextMode: InputMode) => {
    if (nextMode === 'upload' && webcamActive) {
      stopWebcam();
    }
    setMode(nextMode);
    setErrorBanner(null);
  };

  const handleResetStats = () => {
    setCounts(createEmptyCounts());
    setHistory([]);
    try {
      localStorage.removeItem(STORAGE_KEY);
    } catch {
      // Ignore
    }
  };

  const activeFaces = analysis?.faces ?? [];
  const activeFace = activeFaces[selectedFaceIndex] ?? analysis?.primaryResult ?? null;

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900 flex flex-col">
      {/* 3-Zone Top Bar */}
      <header className="border-b border-slate-200 bg-white">
        <div className="mx-auto flex max-w-7xl items-center justify-between gap-8 px-6 py-4">
          <a
            href="#top"
            className="text-lg font-bold tracking-tight text-slate-900 whitespace-nowrap shrink-0"
          >
            Facial Emotion Lab
          </a>

          <nav className="hidden md:flex items-center gap-6 text-sm font-medium text-slate-600">
            <a
              href="#analyzer"
              onClick={() => handleModeChange('upload')}
              className="hover:text-slate-900 transition-colors whitespace-nowrap shrink-0"
            >
              Image Upload
            </a>
            <a
              href="#analyzer"
              onClick={() => handleModeChange('webcam')}
              className="hover:text-slate-900 transition-colors whitespace-nowrap shrink-0"
            >
              Live Webcam
            </a>
            <a
              href="#analytics"
              className="hover:text-slate-900 transition-colors whitespace-nowrap shrink-0"
            >
              Session Analytics
            </a>
          </nav>

          <div className="shrink-0">
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="inline-flex items-center gap-2 rounded-md bg-blue-600 px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-blue-700 whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500"
            >
              <Upload className="h-3.5 w-3.5" aria-hidden="true" />
              Upload Photo
            </button>
          </div>
        </div>
      </header>

      <main id="top" className="mx-auto w-full max-w-7xl flex-1 px-6 py-8 space-y-8">
        {/* Intro Strip */}
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div className="max-w-2xl">
            <h1 className="text-2xl font-bold tracking-tight text-slate-900 sm:text-3xl text-balance">
              Human Emotion Recognition &amp; Expression Telemetry
            </h1>
            <p className="mt-1.5 text-sm text-slate-600">
              Detect faces, overlay bounding boxes, and inspect visible expression probabilities across all 7 FER-2013 classes from uploaded photos or live webcam frames.
            </p>
          </div>
          <div className="flex items-center gap-2 text-xs text-slate-500 whitespace-nowrap">
            <span>7 FER-2013 Classes</span>
            <span aria-hidden="true">·</span>
            <span>Face Bounding Box</span>
            <span aria-hidden="true">·</span>
            <span>Real-Time Probability Bars</span>
          </div>
        </div>

        {errorBanner && (
          <div
            role="alert"
            className="flex items-start justify-between gap-4 rounded-lg border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800"
          >
            <div className="flex items-start gap-2.5">
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-rose-600" aria-hidden="true" />
              <span>{errorBanner}</span>
            </div>
            <button
              type="button"
              onClick={() => setErrorBanner(null)}
              className="text-xs font-semibold text-rose-700 hover:text-rose-900 whitespace-nowrap shrink-0"
            >
              Dismiss
            </button>
          </div>
        )}

        {/* Primary Split Console: Input Viewport (Left) + Always-Visible Prediction Results (Right) */}
        <section id="analyzer" className="grid grid-cols-1 gap-6 lg:grid-cols-12 items-stretch">
          {/* Left Panel: Image Upload or Webcam Stage */}
          <div className="lg:col-span-7 flex flex-col rounded-lg border border-slate-200 bg-white p-5">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 pb-4">
              <div
                className="inline-flex rounded-md border border-slate-200 bg-slate-100 p-1"
                role="tablist"
                aria-label="Analysis input source"
              >
                <button
                  type="button"
                  role="tab"
                  aria-selected={mode === 'upload'}
                  onClick={() => handleModeChange('upload')}
                  className={`rounded px-3.5 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
                    mode === 'upload'
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  Image Upload
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={mode === 'webcam'}
                  onClick={() => handleModeChange('webcam')}
                  className={`rounded px-3.5 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
                    mode === 'webcam'
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  Live Webcam
                </button>
              </div>

              {mode === 'upload' ? (
                <div className="flex flex-wrap items-center gap-2">
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept=".jpg,.jpeg,.png,.webp,image/jpeg,image/png,image/webp"
                    className="sr-only"
                    onChange={(e) => {
                      const file = e.target.files?.[0];
                      if (file) void handleFileSelected(file);
                      e.target.value = '';
                    }}
                  />
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    className="rounded-md border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 whitespace-nowrap shrink-0"
                  >
                    Choose File
                  </button>
                  <button
                    type="button"
                    disabled={isAnalyzing}
                    onClick={() => void handleManualReanalyze()}
                    className="inline-flex items-center gap-1.5 rounded-md bg-blue-600 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-blue-700 disabled:opacity-50 whitespace-nowrap shrink-0"
                  >
                    {isAnalyzing && <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />}
                    {isAnalyzing ? 'Analyzing...' : 'Analyze Image'}
                  </button>
                </div>
              ) : (
                <div className="flex flex-wrap items-center gap-2">
                  {!webcamActive ? (
                    <button
                      type="button"
                      onClick={() => void startWebcam()}
                      className="inline-flex items-center gap-1.5 rounded-md bg-blue-600 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-blue-700 whitespace-nowrap shrink-0"
                    >
                      <Camera className="h-3.5 w-3.5" aria-hidden="true" />
                      Start Webcam
                    </button>
                  ) : (
                    <>
                      <button
                        type="button"
                        onClick={() => setAutoStream((prev) => !prev)}
                        className={`rounded-md border px-3 py-1.5 text-xs font-semibold whitespace-nowrap shrink-0 ${
                          autoStream
                            ? 'border-blue-200 bg-blue-50 text-blue-700'
                            : 'border-slate-200 bg-white text-slate-700'
                        }`}
                      >
                        {autoStream ? 'Auto-Scan: On' : 'Auto-Scan: Off'}
                      </button>
                      <button
                        type="button"
                        disabled={webcamBusy}
                        onClick={() => void captureAndAnalyzeWebcamFrame()}
                        className="rounded-md border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50 whitespace-nowrap shrink-0"
                      >
                        {webcamBusy ? 'Scanning...' : 'Analyze Snapshot'}
                      </button>
                      <button
                        type="button"
                        onClick={stopWebcam}
                        className="inline-flex items-center gap-1.5 rounded-md bg-slate-900 px-3 py-1.5 text-xs font-semibold text-white hover:bg-slate-800 whitespace-nowrap shrink-0"
                      >
                        <CameraOff className="h-3.5 w-3.5" aria-hidden="true" />
                        Stop
                      </button>
                    </>
                  )}
                </div>
              )}
            </div>

            {mode === 'upload' ? (
              <div className="mt-4 flex flex-1 flex-col gap-4">
                <div
                  onDragOver={(e) => {
                    e.preventDefault();
                    setIsDragging(true);
                  }}
                  onDragLeave={() => setIsDragging(false)}
                  onDrop={(e) => {
                    e.preventDefault();
                    setIsDragging(false);
                    const file = e.dataTransfer.files?.[0];
                    if (file) void handleFileSelected(file);
                  }}
                  className={`relative flex min-h-[360px] flex-1 items-center justify-center overflow-hidden rounded-md border bg-slate-950 p-4 transition-colors ${
                    isDragging ? 'border-blue-500 ring-2 ring-blue-500/30' : 'border-slate-200'
                  }`}
                >
                  {imageLoadError ? (
                    <div className="flex flex-col items-center gap-2 text-center text-slate-400">
                      <ScanFace className="h-10 w-10 text-slate-500" aria-hidden="true" />
                      <p className="text-sm font-medium text-slate-200">
                        Unable to preview image
                      </p>
                      <button
                        type="button"
                        onClick={() => fileInputRef.current?.click()}
                        className="mt-1 rounded-md bg-blue-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-blue-700"
                      >
                        Select Another Photo
                      </button>
                    </div>
                  ) : (
                    <div className="relative inline-flex max-w-full items-center justify-center">
                      <img
                        src={previewUrl}
                        alt="Uploaded portrait for facial emotion recognition"
                        referrerPolicy="no-referrer"
                        onError={() => setImageLoadError(true)}
                        className="max-h-[420px] w-auto max-w-full rounded object-contain block"
                      />
                      {analysis?.faceDetected && (
                        <BoundingBoxOverlay
                          faces={analysis.faces}
                          selectedFaceIndex={selectedFaceIndex}
                          onSelectFace={setSelectedFaceIndex}
                        />
                      )}
                    </div>
                  )}

                  {isAnalyzing && (
                    <div className="absolute inset-0 flex items-center justify-center bg-slate-950/55">
                      <div className="flex items-center gap-2.5 rounded-md bg-white px-4 py-2.5 text-xs font-semibold text-slate-900 shadow-sm">
                        <Loader2 className="h-4 w-4 animate-spin text-blue-600" aria-hidden="true" />
                        Detecting face and classifying expression...
                      </div>
                    </div>
                  )}
                </div>

                <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-xs font-medium text-slate-500">Sample Portraits:</span>
                    {SAMPLE_PORTRAITS.map((sample) => (
                      <button
                        key={sample.id}
                        type="button"
                        disabled={isAnalyzing}
                        onClick={() => void analyzeSamplePortrait(sample)}
                        className={`rounded-md border px-2.5 py-1 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                          activeSampleId === sample.id
                            ? 'border-blue-600 bg-blue-50 text-blue-700'
                            : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                        }`}
                      >
                        {sample.label}
                      </button>
                    ))}
                  </div>
                  <span className="text-xs text-slate-500">
                    Drag &amp; drop JPG, PNG, or WEBP (max 5 MB)
                  </span>
                </div>
              </div>
            ) : (
              <div className="mt-4 flex flex-1 flex-col gap-3">
                <div className="relative flex min-h-[360px] flex-1 items-center justify-center overflow-hidden rounded-md border border-slate-200 bg-slate-950 p-4">
                  <div className={`relative inline-flex max-w-full items-center justify-center ${webcamActive ? '' : 'hidden'}`}>
                    <video
                      ref={videoRef}
                      autoPlay
                      playsInline
                      muted
                      className="max-h-[420px] w-auto max-w-full rounded object-contain block"
                    />
                    <BoundingBoxOverlay
                      faces={webcamFaces}
                      selectedFaceIndex={selectedFaceIndex}
                      onSelectFace={setSelectedFaceIndex}
                    />
                  </div>

                  {!webcamActive && (
                    <div className="flex max-w-sm flex-col items-center gap-3 text-center">
                      <Camera className="h-9 w-9 text-slate-400" aria-hidden="true" />
                      <div>
                        <p className="text-sm font-semibold text-white">
                          Real-Time Webcam Recognition
                        </p>
                        <p className="mt-1 text-xs text-slate-400">
                          Click &ldquo;Start Webcam&rdquo; to detect faces and inspect live expression probabilities directly in your browser.
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => void startWebcam()}
                        className="mt-1 rounded-md bg-blue-600 px-4 py-2 text-xs font-semibold text-white hover:bg-blue-700"
                      >
                        Start Webcam
                      </button>
                    </div>
                  )}
                </div>

                <div className="flex items-center justify-between text-xs text-slate-500">
                  <span>
                    {webcamActive
                      ? webcamBusy
                        ? 'Analyzing live camera frame...'
                        : autoStream
                          ? 'Streaming snapshots every 2.2 seconds'
                          : 'Manual snapshot mode active'
                      : 'Camera inactive'}
                  </span>
                  <span className="font-mono tabular-nums">
                    {webcamFaces.length > 0
                      ? `${webcamFaces.length} face${webcamFaces.length > 1 ? 's' : ''} in frame`
                      : 'Awaiting frame'}
                  </span>
                </div>
              </div>
            )}
          </div>

          {/* Right Panel: Always-Visible Prediction Readout */}
          <div className="lg:col-span-5 flex flex-col justify-between rounded-lg border border-slate-200 bg-white p-6">
            <div className="space-y-6">
              <div className="flex items-start justify-between gap-4 border-b border-slate-200 pb-4">
                <div>
                  <h2 className="text-base font-semibold text-slate-900">
                    Prediction Output
                  </h2>
                  <p className="mt-0.5 text-xs text-slate-500">
                    Primary facial expression and class probability distribution
                  </p>
                </div>
                {activeFaces.length > 1 && (
                  <div className="flex items-center gap-1 rounded-md border border-slate-200 bg-slate-50 p-0.5">
                    {activeFaces.map((face, idx) => (
                      <button
                        key={idx}
                        type="button"
                        onClick={() => setSelectedFaceIndex(idx)}
                        className={`rounded px-2 py-1 text-xs font-medium whitespace-nowrap ${
                          idx === selectedFaceIndex
                            ? 'bg-white text-slate-900 shadow-xs'
                            : 'text-slate-600 hover:text-slate-900'
                        }`}
                      >
                        Face {idx + 1} ({face.emotion})
                      </button>
                    ))}
                  </div>
                )}
              </div>

              {/* Primary Expression Callout */}
              <div className="rounded-md border border-slate-200 bg-slate-50 p-4">
                <div className="flex items-baseline justify-between gap-4">
                  <div>
                    <div className="text-xs font-medium text-slate-500">
                      Predicted Facial Expression
                    </div>
                    <div className="mt-1 text-3xl font-bold tracking-tight text-slate-900">
                      {isAnalyzing && !activeFace
                        ? 'Analyzing...'
                        : analysis && !analysis.faceDetected
                          ? 'No Face Detected'
                          : activeFace
                            ? activeFace.emotion
                            : 'Ready to Analyze'}
                    </div>
                  </div>
                  <div className="text-right">
                    <div className="text-xs font-medium text-slate-500">Confidence</div>
                    <div className="mt-1 font-mono text-2xl font-bold tabular-nums text-blue-600">
                      {activeFace ? `${activeFace.confidence.toFixed(1)}%` : '--'}
                    </div>
                  </div>
                </div>

                {analysis && !analysis.faceDetected && (
                  <p className="mt-3 text-xs text-amber-700">
                    {analysis.message || 'No clear human face was detected. Try a front-facing portrait with even lighting.'}
                  </p>
                )}

                {activeFace && (
                  <div className="mt-3 space-y-2 border-t border-slate-200 pt-3">
                    <p className="text-xs leading-relaxed text-slate-700">
                      <span className="font-semibold text-slate-900">Observed Cues: </span>
                      {activeFace.cues}
                    </p>
                    <div className="flex flex-wrap items-center gap-3 font-mono text-[11px] tabular-nums text-slate-500">
                      <span>
                        Box [{activeFace.box.xmin}, {activeFace.box.ymin}] → [{activeFace.box.xmax}, {activeFace.box.ymax}]
                      </span>
                      <span aria-hidden="true">·</span>
                      <span>
                        Updated {new Date(analysis!.analyzedAt).toLocaleTimeString([], {
                          hour: '2-digit',
                          minute: '2-digit',
                          second: '2-digit',
                        })}
                      </span>
                    </div>
                  </div>
                )}
              </div>

              {/* 7 FER-2013 Probability Bars */}
              <div>
                <div className="mb-3 flex items-center justify-between text-xs">
                  <span className="font-semibold text-slate-700">
                    Emotion Probability Breakdown
                  </span>
                  <span className="font-mono tabular-nums text-slate-500">
                    0% – 100%
                  </span>
                </div>
                <EmotionProbabilityBars
                  scores={activeFace?.scores ?? null}
                  topEmotion={activeFace?.emotion ?? null}
                />
              </div>
            </div>

            <p className="mt-6 border-t border-slate-100 pt-4 text-xs leading-relaxed text-slate-500">
              Classification reflects visible facial expression patterns across the 7 FER-2013 categories and does not infer private internal feelings.
            </p>
          </div>
        </section>

        {/* Bottom Section: Session Analytics Dashboard */}
        <EmotionAnalyticsDashboard
          counts={counts}
          history={history}
          onReset={handleResetStats}
        />
      </main>
    </div>
  );
}
