import type { ReportView } from "fuse-telemetry/contracts";
import type { Dom } from "./dom.js";
import type { createWorkspaceApi } from "./api.js";

export interface PrivateMedia {
  blob(path: string): Promise<string>;
  error(
    error: unknown,
    target: HTMLElement,
    retry: () => void,
    current?: () => boolean,
  ): void;
  active(): boolean;
  release(url: string): void;
  onDispose(callback: () => void): void;
}

export function createPrivateMedia(
  api: ReturnType<typeof createWorkspaceApi>,
  signal: AbortSignal,
  error: PrivateMedia["error"],
): PrivateMedia {
  const urls = new Set<string>();
  signal.addEventListener(
    "abort",
    () => {
      for (const url of urls) URL.revokeObjectURL(url);
      urls.clear();
    },
    { once: true },
  );
  return {
    async blob(path) {
      const blob = await api.blob(path, signal);
      if (signal.aborted) throw new DOMException("Aborted", "AbortError");
      const url = URL.createObjectURL(blob);
      urls.add(url);
      return url;
    },
    error,
    active: () => !signal.aborted,
    release(url) {
      URL.revokeObjectURL(url);
      urls.delete(url);
    },
    onDispose(callback) {
      signal.addEventListener("abort", callback, { once: true });
    },
  };
}

export function screenshot(dom: Dom, report: ReportView, media: PrivateMedia) {
  const { node, button } = dom;
  const preview = node("div", "screenshot-preview");
  function display(url: string) {
    const image = node("img");
    image.src = url;
    image.alt = `Screenshot attached to ${report.category} report for ${report.gameId}`;
    image.loading = "lazy";
    image.onerror = () => {
      if (!media.active()) return;
      show.disabled = false;
      preview.replaceChildren(
        node(
          "p",
          "error",
          "This screenshot could not be displayed. Try loading it again.",
        ),
      );
      media.release(url);
    };
    preview.replaceChildren(image);
    show.disabled = true;
    show.textContent = "Screenshot loaded";
  }

  const load = async () => {
    show.disabled = true;
    preview.replaceChildren(node("p", "muted", "Loading private screenshot…"));
    try {
      const url = await media.blob(report.screenshotUrl!);
      if (!media.active()) return;
      display(url);
    } catch (error) {
      if (media.active()) {
        show.disabled = false;
        media.error(error, preview, () => {
          void load();
        });
      }
    }
  };
  const show = button("View screenshot", () => {
    void load();
  });
  return { show, preview };
}
