/* global importScripts, Module */
// Runs qpdf (WebAssembly) off the main thread, on this device. A fresh instance is made per job,
// because qpdf's main() can only run once per instance.
importScripts("/vendor/qpdf/qpdf.js");

self.onmessage = async (event) => {
  const { id, args, inputs, output } = event.data;
  const stderr = [];
  try {
    const qpdf = await Module({
      locateFile: () => "/vendor/qpdf/qpdf.wasm",
      noInitialRun: true,
      print: () => {},
      printErr: (text) => stderr.push(text),
    });
    for (const [path, bytes] of Object.entries(inputs)) qpdf.FS.writeFile(path, bytes);
    let code;
    try {
      code = qpdf.callMain(args);
    } catch (error) {
      code = typeof error?.status === "number" ? error.status : 2;
    }
    let result = null;
    if (output) {
      try {
        result = qpdf.FS.readFile(output);
      } catch {
        result = null;
      }
    }
    self.postMessage({ id, code, stderr: stderr.join("\n"), output: result }, result ? [result.buffer] : []);
  } catch (error) {
    self.postMessage({ id, code: -1, stderr: String(error), output: null });
  }
};
