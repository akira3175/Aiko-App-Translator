// @vitest-environment jsdom
import { afterEach, expect, it } from "vitest";
import { cleanup, fireEvent, render } from "@testing-library/react";
import { readPreferences, usePairedScroll } from "./WorkspacePreferences";

afterEach(() => { cleanup(); localStorage.clear(); });

it("keeps essential navigation and clamps invalid stored dimensions", () => {
  localStorage.setItem("aiko-web-workspace-v1", JSON.stringify({
    hidden: ["translate", "settings", "characters"], order: ["translate"],
    size: 100, split: 0, reviewWidth: 999, font: "missing",
  }));
  expect(readPreferences()).toMatchObject({
    hidden: ["characters"], size: 26, split: 30, reviewWidth: 520, font: "Segoe UI",
    order: ["translate", "characters", "context", "pronouns", "settings"],
  });
});

function Pair({ enabled }: { enabled: boolean }) {
  return <div {...usePairedScroll(enabled, "chapter", false, true)}>
    <section className="native-editor-body"><textarea /></section>
    <section><div className="markdown-preview" /></section>
  </div>;
}

it("links relative scroll positions in either direction only when enabled", () => {
  const { container, rerender } = render(<Pair enabled={false} />);
  const source = container.querySelector("textarea")!;
  const target = container.querySelector(".markdown-preview")!;
  for (const element of [source, target]) {
    Object.defineProperties(element, {
      clientHeight: { value: 100 }, scrollHeight: { value: element === source ? 500 : 900 },
    });
  }
  source.scrollTop = 200;
  fireEvent.scroll(source);
  expect(target.scrollTop).toBe(0);
  rerender(<Pair enabled />);
  expect(target.scrollTop).toBe(400);
  target.scrollTop = 600;
  fireEvent.scroll(target);
  expect(source.scrollTop).toBe(300);
  source.scrollTop = 100;
  fireEvent.scroll(source);
  expect(target.scrollTop).toBe(200);
});
