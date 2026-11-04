// @vitest-environment jsdom

import { renderToStaticMarkup } from "react-dom/server";
import { expect, it } from "vitest";
import { ContactAvatar } from "./contact-avatar";

it("shows the person's photo when there is one, with no alt text because the name sits beside it", () => {
  const html = renderToStaticMarkup(
    <ContactAvatar name="Ada Lovelace" photo="data:image/png;base64,AA==" />,
  );
  expect(html).toContain('src="data:image/png;base64,AA=="');
  expect(html).toContain('alt=""');
});

it("falls back to the initials of the first and last name", () => {
  expect(renderToStaticMarkup(<ContactAvatar name="Ada King Lovelace" photo={null} />)).toContain(
    ">AL<",
  );
  expect(renderToStaticMarkup(<ContactAvatar name="ada" />)).toContain(">A<");
});
