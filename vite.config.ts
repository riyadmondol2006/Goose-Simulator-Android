import { defineConfig } from "vite";

export default defineConfig({
  // "./" makes the built files work from any sub-folder (and inside the app)
  base: "./",
  optimizeDeps: {
    // Havok loads its .wasm file relative to its own script, so it must not be pre-bundled.
    exclude: ["@babylonjs/havok"],
  },
  build: {
    chunkSizeWarningLimit: 2000,
    rolldownOptions: {
      output: {
        // The libraries change much less often than the game, so they get their own files and stay cached over an
        // update. "$initial" leaves what Babylon loads only when needed (shaders, texture loaders) in separate files.
        codeSplitting: {
          groups: [
            { name: "babylon", test: /node_modules[\\/]@babylonjs[\\/]core/, tags: ["$initial"] },
            { name: "havok", test: /node_modules[\\/]@babylonjs[\\/]havok/ },
          ],
        },
      },
    },
  },
});
