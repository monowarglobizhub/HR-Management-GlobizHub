// ============================================================
// v3.44.0 — Face ID runtime (face-api.js loaded from CDN)
// ============================================================
// The face-recognition runtime + tiny model weights are loaded lazily from
// a CDN at RUNTIME (dynamic import), so:
//   • nothing heavy is added to the Next.js bundle
//   • the build never depends on WASM/model assets
//   • offline deployments simply show a friendly "models unavailable"
//     fallback and staff can still use the normal clock buttons.
// Pipeline: tinyFaceDetector (fast) → faceLandmark68TinyNet →
// faceRecognitionNet → 128-d descriptor. Matching happens server-side.
// ============================================================

type FaceApiModule = any;

let faceApiPromise: Promise<FaceApiModule> | null = null;
let modelsLoaded = false;

const FACE_API_ESM_URL =
  "https://cdn.jsdelivr.net/npm/@vladmandic/face-api@1.7.15/dist/face-api.esm.js";
const MODEL_BASE_URL =
  "https://cdn.jsdelivr.net/npm/@vladmandic/face-api@1.7.15/model";

/** Whether this browser can run the Face ID pipeline at all. */
export function isFaceIdSupported(): boolean {
  if (typeof window === "undefined") return false;
  return !!(
    navigator.mediaDevices?.getUserMedia && (window as any).WebAssembly
  );
}

/** Lazily import the face-api ESM bundle (cached after first load). */
async function loadFaceApi(): Promise<FaceApiModule> {
  if (!faceApiPromise) {
    faceApiPromise = import(/* webpackIgnore: true */ FACE_API_ESM_URL).catch(
      (err) => {
        faceApiPromise = null; // allow retry next time
        throw err;
      },
    );
  }
  return faceApiPromise;
}

/**
 * Load the runtime + models. Throws when the CDN is unreachable — callers
 * must catch and show a fallback.
 */
export async function loadFaceIdRuntime(): Promise<void> {
  const faceapi = await loadFaceApi();
  if (!modelsLoaded) {
    await faceapi.nets.tinyFaceDetector.loadFromUri(MODEL_BASE_URL);
    await faceapi.nets.faceLandmark68TinyNet.loadFromUri(MODEL_BASE_URL);
    await faceapi.nets.faceRecognitionNet.loadFromUri(MODEL_BASE_URL);
    modelsLoaded = true;
  }
}

export function isFaceIdRuntimeReady(): boolean {
  return modelsLoaded;
}

const DETECTOR_OPTIONS = () => {
  // Called lazily so faceapi is guaranteed loaded.
  const faceapi = (window as any).__globizFaceApi as FaceApiModule;
  return new faceapi.TinyFaceDetectorOptions({
    inputSize: 320,
    scoreThreshold: 0.5,
  });
};

function stashModule(faceapi: FaceApiModule) {
  (window as any).__globizFaceApi = faceapi;
}

/**
 * Detect a face in a video/canvas and return its 128-d descriptor.
 * Returns null when no face (or more than one ambiguous frame) is found.
 */
export async function detectFaceDescriptor(
  source: HTMLVideoElement | HTMLCanvasElement,
): Promise<{ descriptor: number[]; box?: { x: number; y: number; width: number; height: number } } | null> {
  const faceapi = await loadFaceApi();
  stashModule(faceapi);
  const result = await faceapi
    .detectSingleFace(source, DETECTOR_OPTIONS())
    .withFaceLandmarks(true)
    .withFaceDescriptor();
  if (!result) return null;
  return {
    descriptor: Array.from(result.descriptor) as number[],
    box: result.detection?.box
      ? {
          x: result.detection.box.x,
          y: result.detection.box.y,
          width: result.detection.box.width,
          height: result.detection.box.height,
        }
      : undefined,
  };
}

/** Start the camera; returns the stream so callers can stop it later. */
export async function startCamera(
  video: HTMLVideoElement,
  facingMode: "user" | "environment" = "user",
): Promise<MediaStream> {
  const stream = await navigator.mediaDevices.getUserMedia({
    video: { facingMode, width: { ideal: 640 }, height: { ideal: 480 } },
    audio: false,
  });
  video.srcObject = stream;
  await video.play().catch(() => undefined);
  return stream;
}

export function stopCamera(stream: MediaStream | null) {
  stream?.getTracks().forEach((t) => t.stop());
}
