const INPUT_SIZE = 512;

let worker: Worker | null = null;

/** The detailed option: a larger model, better on hair and fine edges. Runs off the main thread, on this device. */
export function detailedPersonMask(canvas: HTMLCanvasElement) {
  // The model takes dimensions in multiples of 32.
  const ratio = INPUT_SIZE / Math.min(canvas.width, canvas.height);
  const width = Math.max(32, Math.round((canvas.width * ratio) / 32) * 32);
  const height = Math.max(32, Math.round((canvas.height * ratio) / 32) * 32);
  const small = document.createElement("canvas");
  small.width = width;
  small.height = height;
  const context = small.getContext("2d");
  if (!context) throw new Error("Canvas is not available");
  context.drawImage(canvas, 0, 0, width, height);
  const rgba = context.getImageData(0, 0, width, height).data;

  worker ??= new Worker(new URL("./matting.worker.ts", import.meta.url), { type: "module" });
  const active = worker;
  return new Promise<{ alpha: Float32Array; width: number; height: number }>((resolve, reject) => {
    active.onmessage = (event) => {
      if (event.data.error) reject(new Error(event.data.error));
      else resolve(event.data);
    };
    active.onerror = (event) => {
      worker = null;
      reject(new Error(event.message));
    };
    active.postMessage({ rgba, width, height });
  });
}
