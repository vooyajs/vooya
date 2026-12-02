// Loaded only into the production Nitro test process. Even a swallowed attempt
// leaves a marker in the captured server logs.
for (const method of ["compile", "compileStreaming", "instantiate", "instantiateStreaming"]) {
  WebAssembly[method] = () => {
    const message = `Unexpected server WebAssembly.${method}`;
    console.error(message);
    throw new Error(message);
  };
}
