import 'dotenv/config';
import express from 'express';
import type { Request, Response } from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { GoogleGenAI, ThinkingLevel, Type } from '@google/genai';
import type { EmotionLabel, DetectedFaceResult, EmotionAnalysisResponse } from './src/types/emotion.ts';
import { FER_EMOTIONS } from './src/types/emotion.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT || 3000);
const IS_PRODUCTION = process.env.NODE_ENV === 'production';

const ALLOWED_MIME_TYPES = new Set([
  'image/jpeg',
  'image/jpg',
  'image/png',
  'image/webp',
]);

function getGeminiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    throw new Error('GEMINI_API_KEY is not configured on the server.');
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

function parseImagePayload(imageInput: string, fallbackMime?: string): { mimeType: string; base64Data: string } {
  const trimmed = imageInput.trim();
  const dataUrlMatch = /^data:([^;]+);base64,(.+)$/s.exec(trimmed);

  if (dataUrlMatch) {
    const rawMime = dataUrlMatch[1].toLowerCase();
    const mimeType = rawMime === 'image/jpg' ? 'image/jpeg' : rawMime;
    if (!ALLOWED_MIME_TYPES.has(mimeType)) {
      throw new Error('Unsupported image format. Please use JPG, PNG, or WEBP.');
    }
    return { mimeType, base64Data: dataUrlMatch[2].replace(/\s+/g, '') };
  }

  const normalizedMime = (fallbackMime || 'image/jpeg').toLowerCase();
  const mimeType = normalizedMime === 'image/jpg' ? 'image/jpeg' : normalizedMime;
  if (!ALLOWED_MIME_TYPES.has(mimeType)) {
    throw new Error('Unsupported image format. Please use JPG, PNG, or WEBP.');
  }

  return { mimeType, base64Data: trimmed.replace(/\s+/g, '') };
}

function normalizeEmotionScores(rawScores: Partial<Record<EmotionLabel, number>> | undefined): {
  scores: Record<EmotionLabel, number>;
  topEmotion: EmotionLabel;
  confidence: number;
} {
  const rawValues: Record<EmotionLabel, number> = {
    Angry: 0,
    Disgust: 0,
    Fear: 0,
    Happy: 0,
    Neutral: 0,
    Sad: 0,
    Surprise: 0,
  };

  let sum = 0;
  for (const label of FER_EMOTIONS) {
    const val = Number(rawScores?.[label] ?? 0);
    const clamped = Number.isFinite(val) ? Math.max(0, val) : 0;
    rawValues[label] = clamped;
    sum += clamped;
  }

  if (sum <= 0) {
    rawValues.Neutral = 100;
    sum = 100;
  }

  const normalized: Record<EmotionLabel, number> = {
    Angry: 0,
    Disgust: 0,
    Fear: 0,
    Happy: 0,
    Neutral: 0,
    Sad: 0,
    Surprise: 0,
  };

  let topEmotion: EmotionLabel = 'Neutral';
  let topScore = -1;

  for (const label of FER_EMOTIONS) {
    const pct = Math.round(((rawValues[label] / sum) * 100) * 10) / 10;
    normalized[label] = pct;
    if (pct > topScore) {
      topScore = pct;
      topEmotion = label;
    }
  }

  return {
    scores: normalized,
    topEmotion,
    confidence: Math.max(0, Math.min(100, topScore)),
  };
}

function clampBoxCoordinate(value: unknown, fallback: number): number {
  const num = Number(value);
  if (!Number.isFinite(num)) return fallback;
  return Math.max(0, Math.min(1000, Math.round(num)));
}

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '12mb' }));

  app.get('/api/health', (_req: Request, res: Response) => {
    const hasKey = Boolean(process.env.GEMINI_API_KEY);
    res.json({
      status: hasKey ? 'ready' : 'missing_key',
      model_loaded: hasKey,
      message: hasKey
        ? 'Facial emotion classifier is ready.'
        : 'Server configuration pending.',
    });
  });

  app.post('/api/analyze', async (req: Request, res: Response) => {
    try {
      const { image, mimeType: requestedMime } = req.body as {
        image?: string;
        mimeType?: string;
      };

      if (!image || typeof image !== 'string') {
        res.status(400).json({ error: 'No image data provided for analysis.' });
        return;
      }

      const { mimeType, base64Data } = parseImagePayload(image, requestedMime);
      const byteLength = Buffer.byteLength(base64Data, 'base64');
      if (byteLength > 6 * 1024 * 1024) {
        res.status(413).json({ error: 'Image exceeds the 5 MB upload limit.' });
        return;
      }

      const ai = getGeminiClient();

      const response = await ai.models.generateContent({
        model: 'gemini-4-hydrogen',
        contents: {
          parts: [
            {
              inlineData: {
                mimeType,
                data: base64Data,
              },
            },
            {
              text: [
                'Analyze visible human facial expressions in this image using the 7 FER-2013 emotion categories: Angry, Disgust, Fear, Happy, Neutral, Sad, Surprise.',
                'If no clear human face is visible, set faceDetected to false, return an empty faces array, and explain why in message.',
                'For each visible human face (most prominent face first):',
                '1. Return tight normalized face bounding box coordinates [ymin, xmin, ymax, xmax] scaled from 0 to 1000.',
                '2. Score all 7 FER-2013 emotion probabilities from 0 to 100 so they sum to 100.',
                '3. Provide a concise 1-sentence visual cue summary describing observable facial muscle patterns (mouth, eyebrows, eyes, jaw) without guessing internal feelings.',
              ].join('\n'),
            },
          ],
        },
        config: {
          thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              faceDetected: {
                type: Type.BOOLEAN,
                description: 'True if at least one human face is visible in the image.',
              },
              message: {
                type: Type.STRING,
                description: 'Short note if no face is detected or if image is unclear.',
              },
              faces: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    box: {
                      type: Type.OBJECT,
                      properties: {
                        ymin: { type: Type.NUMBER },
                        xmin: { type: Type.NUMBER },
                        ymax: { type: Type.NUMBER },
                        xmax: { type: Type.NUMBER },
                      },
                      required: ['ymin', 'xmin', 'ymax', 'xmax'],
                    },
                    scores: {
                      type: Type.OBJECT,
                      properties: {
                        Angry: { type: Type.NUMBER },
                        Disgust: { type: Type.NUMBER },
                        Fear: { type: Type.NUMBER },
                        Happy: { type: Type.NUMBER },
                        Neutral: { type: Type.NUMBER },
                        Sad: { type: Type.NUMBER },
                        Surprise: { type: Type.NUMBER },
                      },
                      required: ['Angry', 'Disgust', 'Fear', 'Happy', 'Neutral', 'Sad', 'Surprise'],
                    },
                    cues: {
                      type: Type.STRING,
                      description: 'Observable facial expression cues.',
                    },
                  },
                  required: ['box', 'scores', 'cues'],
                },
              },
            },
            required: ['faceDetected', 'faces'],
          },
        },
      });

      const rawText = (response.text ?? '{}').trim();
      const parsed = JSON.parse(rawText) as {
        faceDetected?: boolean;
        message?: string;
        faces?: Array<{
          box?: { ymin?: number; xmin?: number; ymax?: number; xmax?: number };
          scores?: Partial<Record<EmotionLabel, number>>;
          cues?: string;
        }>;
      };

      const faces: DetectedFaceResult[] = Array.isArray(parsed.faces)
        ? parsed.faces.map((face) => {
            const { scores, topEmotion, confidence } = normalizeEmotionScores(face.scores);
            const ymin = clampBoxCoordinate(face.box?.ymin, 150);
            const xmin = clampBoxCoordinate(face.box?.xmin, 200);
            const ymax = clampBoxCoordinate(face.box?.ymax, 850);
            const xmax = clampBoxCoordinate(face.box?.xmax, 800);

            return {
              box: {
                ymin: Math.min(ymin, ymax),
                xmin: Math.min(xmin, xmax),
                ymax: Math.max(ymin, ymax),
                xmax: Math.max(xmin, xmax),
              },
              emotion: topEmotion,
              confidence,
              scores,
              cues: typeof face.cues === 'string' && face.cues.trim()
                ? face.cues.trim()
                : 'Visible facial expression features classified across FER-2013 classes.',
            };
          })
        : [];

      const faceDetected = Boolean(parsed.faceDetected) && faces.length > 0;
      const result: EmotionAnalysisResponse = {
        faceDetected,
        faces,
        primaryResult: faceDetected ? faces[0] : null,
        message: faceDetected
          ? undefined
          : parsed.message || 'No clear human face was detected in this image.',
        analyzedAt: new Date().toISOString(),
      };

      res.json(result);
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Unable to analyze facial expression.';
      console.error('Analyze endpoint error:', error);
      res.status(500).json({ error: message });
    }
  });

  if (!IS_PRODUCTION) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('/{*splat}', (_req: Request, res: Response) => {
      const indexHtml = path.join(distDir, 'index.html');
      if (fs.existsSync(indexHtml)) {
        res.sendFile(indexHtml);
      } else {
        res.status(404).send('Build output not found.');
      }
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
