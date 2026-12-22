import { act, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const nav = vi.hoisted(() => ({ pathname: "/explore" }));
vi.mock("next/navigation", () => ({ usePathname: () => nav.pathname }));

import { AnnouncerProvider } from "./Announcer";
import { RouteAnnouncer } from "./RouteAnnouncer";

const tree = () => (
  <AnnouncerProvider>
    <RouteAnnouncer />
    <a href="/elsewhere">Link</a>
    <main id="main-content" tabIndex={-1} />
  </AnnouncerProvider>
);
const region = () => screen.getByTestId("announcer-polite");
const advance = (ms: number) => act(async () => void (await vi.advanceTimersByTimeAsync(ms)));

describe("RouteAnnouncer", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    nav.pathname = "/explore";
    document.title = "Explore";
  });
  afterEach(() => vi.useRealTimers());

  it("renders an empty live region and leaves focus alone on the initial load", async () => {
    render(tree());
    await advance(2000);
    expect(region()).toHaveAttribute("aria-live", "polite");
    expect(region()).toBeEmptyDOMElement();
    expect(document.body).toHaveFocus();
  });

  it("focuses main and announces the new title on navigation", async () => {
    const { rerender } = render(tree());
    screen.getByRole("link").focus();
    nav.pathname = "/governance/1";
    document.title = "Proposal 1";
    rerender(tree());
    expect(screen.getByRole("main")).toHaveFocus();
    await advance(1);
    expect(region()).toHaveTextContent("Proposal 1");
  });

  it("waits for a title that arrives after the pathname changes", async () => {
    const { rerender } = render(tree());
    nav.pathname = "/governance/1";
    rerender(tree());
    await advance(200);
    expect(region()).toBeEmptyDOMElement();
    document.title = "Proposal 1";
    await advance(1);
    expect(region()).toHaveTextContent("Proposal 1");
  });

  it("falls back to the current title when it does not change", async () => {
    const { rerender } = render(tree());
    nav.pathname = "/explore/1";
    rerender(tree());
    await advance(1001);
    expect(region()).toHaveTextContent("Explore");
  });

  it("does nothing when re-rendered on the same pathname", async () => {
    const { rerender } = render(tree());
    const link = screen.getByRole("link");
    link.focus();
    rerender(tree());
    await advance(2000);
    expect(link).toHaveFocus();
    expect(region()).toBeEmptyDOMElement();
  });
});
