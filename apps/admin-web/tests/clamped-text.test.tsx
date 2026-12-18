import { renderToStaticMarkup } from "react-dom/server";
import { expect, it } from "vitest";
import { ClampedText } from "../components/clamped-text";

it("renders the clamped text with its guest line breaks and no toggle before it is measured", () => {
  const html = renderToStaticMarkup(
    <ClampedText
      text={"Baris satu\nBaris dua"}
      clamp="line-clamp-3 md:line-clamp-2"
      testId="guest-message-text"
      className="max-w-md"
    />,
  );
  expect(html).toMatch(
    /<p id="[^"]+" data-testid="guest-message-text" class="whitespace-pre-wrap wrap-anywhere line-clamp-3 md:line-clamp-2">Baris satu\nBaris dua<\/p>/,
  );
  // The toggle only appears once the browser shows the clamp cuts text off.
  expect(html).not.toContain("<button");
  expect(html).not.toContain("title=");
});
