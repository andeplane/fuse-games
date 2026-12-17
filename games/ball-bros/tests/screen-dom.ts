import { parseHTML } from "linkedom";

export const dom = () => {
  const { document, window } = parseHTML(
    "<html><body><div id='app'></div></body></html>",
  );
  return {
    root: document.querySelector<HTMLElement>("#app")!,
    document,
    window,
  };
};

export const flush = async () => {
  await Promise.resolve();
  await Promise.resolve();
};
