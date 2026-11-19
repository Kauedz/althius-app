// @vitest-environment jsdom

import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "./tabs";

let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

function mockTriggerBox(
  el: HTMLElement,
  box: { left: number; top: number; width: number; height: number },
) {
  Object.defineProperty(el, "offsetLeft", { configurable: true, value: box.left });
  Object.defineProperty(el, "offsetTop", { configurable: true, value: box.top });
  Object.defineProperty(el, "offsetWidth", { configurable: true, value: box.width });
  Object.defineProperty(el, "offsetHeight", { configurable: true, value: box.height });
}

describe("Tabs gliding indicator", () => {
  it("renders cleanly on SSR without an unmeasured indicator", () => {
    const html = renderToStaticMarkup(
      <Tabs defaultValue="a">
        <TabsList>
          <TabsTrigger value="a">Alpha</TabsTrigger>
          <TabsTrigger value="b">Beta</TabsTrigger>
        </TabsList>
        <TabsContent value="a">A</TabsContent>
      </Tabs>,
    );
    expect(html).toContain("Alpha");
    expect(html).not.toContain('data-slot="tabs-indicator"');
  });

  it("positions the indicator on the active tab and animates when switching", () => {
    act(() => {
      root.render(
        <Tabs value="a">
          <TabsList>
            <TabsTrigger value="a">Alpha</TabsTrigger>
            <TabsTrigger value="b">Beta</TabsTrigger>
          </TabsList>
          <TabsContent value="a">A</TabsContent>
          <TabsContent value="b">B</TabsContent>
        </Tabs>,
      );
    });

    const triggers = container.querySelectorAll<HTMLElement>("[data-slot='tabs-trigger']");
    mockTriggerBox(triggers[0]!, { left: 3, top: 3, width: 60, height: 26 });
    mockTriggerBox(triggers[1]!, { left: 67, top: 3, width: 52, height: 26 });

    // Re-render to trigger layout measurement with mocked dimensions.
    act(() => {
      root.render(
        <Tabs value="a">
          <TabsList>
            <TabsTrigger value="a">Alpha</TabsTrigger>
            <TabsTrigger value="b">Beta</TabsTrigger>
          </TabsList>
          <TabsContent value="a">A</TabsContent>
          <TabsContent value="b">B</TabsContent>
        </Tabs>,
      );
    });

    // Switch to tab b.
    act(() => {
      root.render(
        <Tabs value="b">
          <TabsList>
            <TabsTrigger value="a">Alpha</TabsTrigger>
            <TabsTrigger value="b">Beta</TabsTrigger>
          </TabsList>
          <TabsContent value="a">A</TabsContent>
          <TabsContent value="b">B</TabsContent>
        </Tabs>,
      );
    });

    const indicator = container.querySelector<HTMLElement>("[data-slot='tabs-indicator']");
    expect(indicator).not.toBeNull();
    expect(indicator!.style.transform).toBe("translate(67px, 3px)");
    expect(indicator!.style.width).toBe("52px");
  });

  it("renders segmented pill variant with matching indicator styling", () => {
    act(() => {
      root.render(
        <Tabs value="a">
          <TabsList variant="segmented">
            <TabsTrigger value="a">Screen</TabsTrigger>
            <TabsTrigger value="b">Browser</TabsTrigger>
          </TabsList>
          <TabsContent value="a">A</TabsContent>
        </Tabs>,
      );
    });

    const list = container.querySelector<HTMLElement>("[data-slot='tabs-list']");
    expect(list?.getAttribute("data-variant")).toBe("segmented");
    expect(list?.className).toContain("rounded-full");

    const triggers = container.querySelectorAll<HTMLElement>("[data-slot='tabs-trigger']");
    mockTriggerBox(triggers[0]!, { left: 4, top: 4, width: 64, height: 28 });
    act(() => {
      root.render(
        <Tabs value="a">
          <TabsList variant="segmented">
            <TabsTrigger value="a">Screen</TabsTrigger>
            <TabsTrigger value="b">Browser</TabsTrigger>
          </TabsList>
          <TabsContent value="a">A</TabsContent>
        </Tabs>,
      );
    });

    const indicator = container.querySelector<HTMLElement>("[data-slot='tabs-indicator']");
    expect(indicator?.className).toContain("rounded-full");
    expect(indicator?.className).toContain("bg-panel");
  });
});
