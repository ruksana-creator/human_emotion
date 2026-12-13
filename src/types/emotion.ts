export const FER_EMOTIONS = [
  'Angry',
  'Disgust',
  'Fear',
  'Happy',
  'Neutral',
  'Sad',
  'Surprise',
] as const;

export type EmotionLabel = (typeof FER_EMOTIONS)[number];

export interface FaceBoundingBox {
  ymin: number;
  xmin: number;
  ymax: number;
  xmax: number;
}

export interface DetectedFaceResult {
  box: FaceBoundingBox;
  emotion: EmotionLabel;
  confidence: number;
  scores: Record<EmotionLabel, number>;
  cues: string;
}

export interface EmotionAnalysisResponse {
  faceDetected: boolean;
  faces: DetectedFaceResult[];
  primaryResult: DetectedFaceResult | null;
  message?: string;
  analyzedAt: string;
}

export interface SessionHistoryItem {
  id: string;
  source: 'upload' | 'webcam' | 'sample';
  emotion: EmotionLabel;
  confidence: number;
  timestamp: string;
  cues: string;
}
