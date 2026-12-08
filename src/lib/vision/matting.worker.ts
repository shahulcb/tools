import * as ort from "onnxruntime-web/wasm";

ort.env.wasm.wasmPaths = "/vendor/ort/";
// Multi-threading needs special page headers that an embedded app can't rely on.
ort.env.wasm.numThreads = 1;

let session: Promise<ort.InferenceSession> | null = null;

self.onmessage = async (event: MessageEvent<{ rgba: Uint8ClampedArray; width: number; height: number }>) => {
  try {
    const { rgba, width, height } = event.data;
    session ??= ort.InferenceSession.create("/models/modnet_quantized.onnx", { executionProviders: ["wasm"] });
    const model = await session;
    const input = new Float32Array(3 * width * height);
    for (let i = 0; i < width * height; i++) {
      input[i] = (rgba[i * 4] - 127.5) / 127.5;
      input[width * height + i] = (rgba[i * 4 + 1] - 127.5) / 127.5;
      input[2 * width * height + i] = (rgba[i * 4 + 2] - 127.5) / 127.5;
    }
    const outputs = await model.run({ [model.inputNames[0]]: new ort.Tensor("float32", input, [1, 3, height, width]) });
    const alpha = outputs[model.outputNames[0]].data as Float32Array;
    self.postMessage({ alpha, width, height });
  } catch (error) {
    session = null;
    self.postMessage({ error: String(error) });
  }
};
