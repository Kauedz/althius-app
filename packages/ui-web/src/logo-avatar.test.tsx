import { renderToString } from "react-dom/server";
import { expect, it } from "vitest";
import { LogoAvatar } from "./logo-avatar.js";

it("renders Pico", () => {
  expect(renderToString(<LogoAvatar size={32} />)).toContain("alt-pico");
});
