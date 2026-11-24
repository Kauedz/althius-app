// @vitest-environment jsdom

import { expect, it } from "vitest";
import { cachedScribbleCover, SCRIBBLE_COVERS, scribbleCover } from "./scribble-cover";

it("has six scribbles and answers with nothing where the page has no canvas", async () => {
  expect(SCRIBBLE_COVERS).toBe(6);
  expect(cachedScribbleCover(0)).toBeUndefined();
  // jsdom has no canvas, so the cover is empty and the card keeps its dark ground.
  await expect(scribbleCover(0)).resolves.toBe("");
  expect(cachedScribbleCover(0)).toBe("");
  // A variant past the last wraps round to one of the six.
  await expect(scribbleCover(SCRIBBLE_COVERS)).resolves.toBe("");
  expect(cachedScribbleCover(SCRIBBLE_COVERS)).toBe(cachedScribbleCover(0));
});
