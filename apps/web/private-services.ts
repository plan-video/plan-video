import { existsSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { runnerImport, type ViteDevServer } from "vite";

/** Where plan.video's private Clip Studio repository is cloned, if it is. */
export const clipsDir = (envDir: string) => resolve(envDir, "../../services/clips");

/**
 * A module of a private repository cloned into the checkout: null where it isn't cloned, the Error when it doesn't
 * load. The config doesn't import these, so the dev server restarts itself when one of their files changes.
 */
export async function importPrivate<T>(file: string, server: ViteDevServer): Promise<T | Error | null> {
  if (!existsSync(file)) return null;
  try {
    const { module, dependencies } = await runnerImport<T>(file, { configFile: false, logLevel: "error" });
    restartOnChange(server, [file, ...dependencies.map((path) => resolve(path))]);
    return module;
  } catch (error) {
    server.config.logger.error(`${file} didn't load: ${error instanceof Error ? error.message : String(error)}`);
    restartOnChange(server, [dirname(file)]);
    return error instanceof Error ? error : new Error(String(error));
  }
}

function restartOnChange(server: ViteDevServer, paths: string[]) {
  server.watcher.add(paths);
  server.watcher.on("change", (path) => {
    if (paths.some((watched) => path === watched || path.startsWith(`${watched}/`))) void server.restart();
  });
}
