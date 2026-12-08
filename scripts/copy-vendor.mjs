// Copies browser runtimes from node_modules to public/, so they're served from this app instead of a third-party CDN.
import { cpSync, mkdirSync } from "node:fs";

// pdf.js needs these to draw PDFs that use standard fonts without embedding them.
cpSync("node_modules/pdfjs-dist/standard_fonts", "public/vendor/pdfjs/standard_fonts", { recursive: true });
cpSync("node_modules/pdfjs-dist/cmaps", "public/vendor/pdfjs/cmaps", { recursive: true });

const files = {
  "public/vendor/mediapipe": [
    "node_modules/@mediapipe/tasks-vision/wasm/vision_wasm_internal.js",
    "node_modules/@mediapipe/tasks-vision/wasm/vision_wasm_internal.wasm",
  ],
  "public/vendor/qpdf": [
    "node_modules/@neslinesli93/qpdf-wasm/dist/qpdf.js",
    "node_modules/@neslinesli93/qpdf-wasm/dist/qpdf.wasm",
  ],
  "public/vendor/ort": [
    "node_modules/onnxruntime-web/dist/ort-wasm-simd-threaded.mjs",
    "node_modules/onnxruntime-web/dist/ort-wasm-simd-threaded.wasm",
  ],
};

for (const [target, sources] of Object.entries(files)) {
  mkdirSync(target, { recursive: true });
  for (const source of sources) cpSync(source, `${target}/${source.split("/").pop()}`);
}
