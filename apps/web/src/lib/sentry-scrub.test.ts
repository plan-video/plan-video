/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

import { eventFiltersIntegration } from "@sentry/solid";
import { describe, expect, test } from "vitest";

import { FOREIGN_ERRORS, OWN_SCRIPTS, analyticsUrl, raisedByOwnScript, scrubAddressFields, scrubBreadcrumb, scrubEvent, scrubUrl } from "./sentry-scrub";

describe("what goes to the error reports", () => {
  test.each([
    ["https://plan.video/connect/s3cret-link", "https://plan.video/connect/[id]"],
    ["https://plan.video/connect/s3cret-link?from=mail#top", "https://plan.video/connect/[id]"],
    ["/connect/s3cret-link", "/connect/[id]"],
    ["https://plan.video/p/s3cret-id", "https://plan.video/p/[id]"],
    ["https://plan.video/tiktok/callback?code=abc&state=xyz", "https://plan.video/tiktok/callback"],
    ["https://plan.video/auth/callback#access_token=abc", "https://plan.video/auth/callback"],
    ["https://files.test/posts/u/p1?X-Amz-Signature=abc", "https://files.test/posts/u/p1"],
    ["https://plan.video/dashboard", "https://plan.video/dashboard"],
    ["/projects/one", "/projects/one"],
    ["https://plan.video/app/connections", "https://plan.video/app/connections"],
  ])("%s", (url, kept) => expect(scrubUrl(url)).toBe(kept));

  test("an event loses the secrets in its page, referrer, frames and message", () => {
    const event = scrubEvent({
      request: {
        url: "https://plan.video/x/callback?code=abc&state=xyz",
        query_string: "code=abc&state=xyz",
        headers: { Referer: "https://plan.video/connect/s3cret-link", "User-Agent": "Chrome" },
      },
      exception: {
        values: [
          {
            value: "Failed to load https://plan.video/connect/s3cret-link?t=1",
            stacktrace: { frames: [{ filename: "https://plan.video/connect/s3cret-link?t=1", lineno: 1 }] },
          },
        ],
      },
      message: "Could not open https://plan.video/auth/confirm?token_hash=abc",
    });
    expect(JSON.stringify(event)).not.toMatch(/s3cret|abc|xyz/);
    expect(event.request?.headers?.["User-Agent"]).toBe("Chrome");
    expect(event.request?.url).toBe("https://plan.video/x/callback");
  });

  test("a console breadcrumb loses them from what was logged", () => {
    const crumb = scrubBreadcrumb({ message: "failed", data: { arguments: ["failed", "https://r2.test/a?X-Amz-Signature=secret", { url: "https://r2.test/b?token=secret" }, 7] } });
    expect(JSON.stringify(crumb)).not.toContain("secret");
    expect(crumb.data?.arguments).toContain("https://r2.test/a");
  });

  test("a breadcrumb loses them from where it went and what it fetched", () => {
    const crumb = scrubBreadcrumb({ category: "navigation", data: { from: "/connect/s3cret-link", to: "/x/callback?code=abc" } });
    expect(crumb.data).toEqual({ from: "/connect/[id]", to: "/x/callback" });
    expect(scrubBreadcrumb({ category: "fetch", data: { url: "https://files.test/a?sig=abc", method: "PUT" } }).data).toEqual({ url: "https://files.test/a", method: "PUT" });
    expect(scrubBreadcrumb({ category: "console", message: "Opened https://plan.video/p/s3cret-id now" }).message).toBe("Opened https://plan.video/p/[id] now");
  });

  test("an error thrown by a script the app didn't load is left out", () => {
    const filter = eventFiltersIntegration({ allowUrls: [OWN_SCRIPTS] });
    const client = { getOptions: () => ({}) } as unknown as Parameters<NonNullable<typeof filter.processEvent>>[2];
    const thrownIn = (...filenames: string[]) =>
      filter.processEvent!(
        { exception: { values: [{ type: "RangeError", value: "Maximum call stack size exceeded.", stacktrace: { frames: filenames.map((filename) => ({ filename, lineno: 1 })) } }] } },
        {},
        client,
      );
    // Sentry lists frames outermost first. An extension's script added to the page as text reports the page's address.
    expect(thrownIn("https://plan.video/dashboard", "https://plan.video/dashboard")).toBeNull();
    expect(thrownIn("https://plan.video/assets/index-B7FGr_m_.js", "chrome-extension://abc/assets/hook.js")).toBeNull();
    expect(thrownIn("https://www.googletagmanager.com/gtag/js")).toBeNull();
    expect(thrownIn("https://plan.video/dashboard", "https://plan.video/assets/index-B7FGr_m_.js")).not.toBeNull();
    expect(thrownIn("https://self-hosted.test/assets/editor-Ab12.js", "[native code]")).not.toBeNull();
  });

  test("drops a script someone else added as text that failed to parse", () => {
    const filter = eventFiltersIntegration({ allowUrls: [OWN_SCRIPTS], ignoreErrors: FOREIGN_ERRORS });
    const client = { getOptions: () => ({}) } as unknown as Parameters<NonNullable<typeof filter.processEvent>>[2];
    const raised = (type: string, value: string) =>
      filter.processEvent!({ exception: { values: [{ type, value, stacktrace: { frames: [{ filename: "https://plan.video/assets/index-O2ws30UA.js", lineno: 2 }] } }] } }, {}, client);
    // Chrome reports it under whichever of our calls was adding a node at the time, such as Vite's chunk preload.
    expect(raised("SyntaxError", "Failed to execute 'appendChild' on 'Node': Invalid or unexpected token")).toBeNull();
    expect(raised("SyntaxError", "Failed to execute 'insertBefore' on 'Node': Unexpected token '<'")).toBeNull();
    expect(raised("SyntaxError", "Failed to execute 'querySelector' on 'Document': 'a[' is not a valid selector.")).not.toBeNull();
    expect(raised("TypeError", "Failed to execute 'appendChild' on 'Node': parameter 1 is not of type 'Node'.")).not.toBeNull();
  });

  test("an error raised before Sentry started is kept only if one of our scripts raised it", () => {
    // A script that fails to parse has no stack, so allowUrls can't judge it once it reaches Sentry.
    expect(raisedByOwnScript({ filename: "https://plan.video/projects/9a828834" })).toBe(false);
    expect(raisedByOwnScript({ filename: "chrome-extension://abc/inject.js" })).toBe(false);
    expect(raisedByOwnScript({ filename: "https://plan.video/assets/editor-Ab12.js" })).toBe(true);
    expect(raisedByOwnScript({})).toBe(true);
    expect(raisedByOwnScript({ filename: "" })).toBe(true);
  });
});

describe("what goes to analytics", () => {
  test("hides links and sign-in codes, and keeps campaign tags", () => {
    expect(analyticsUrl("https://plan.video/connect/s3cret?utm_source=mail&x=1#top")).toBe("https://plan.video/connect/[id]?utm_source=mail");
    expect(analyticsUrl("https://plan.video/tiktok/callback?code=abc")).toBe("https://plan.video/tiktok/callback");
    expect(analyticsUrl("/p/s3cret")).toBe("/p/[id]");
  });

  test("cleans a clicked link's address out of what autocapture records", () => {
    const chain = 'a:text="Open"attr__href="https://plan.video/connect/s3cret?x=1"href="https://plan.video/p/s3cret";div:nth-child="1"';
    const fields = scrubAddressFields({ $elements_chain: chain, $elements: [{ tag_name: "a", attr__href: "/connect/s3cret", href: "/p/s3cret" }, { tag_name: "div" }] });
    expect(fields.$elements_chain).toBe('a:text="Open"attr__href="https://plan.video/connect/[id]"href="https://plan.video/p/[id]";div:nth-child="1"');
    expect(fields.$elements).toEqual([{ tag_name: "a", attr__href: "/connect/[id]", href: "/p/[id]" }, { tag_name: "div" }]);
  });

  test("cleans every address a page event carries, and nothing else", () => {
    const fields = { $current_url: "https://plan.video/p/s3cret", $pathname: "/connect/s3cret", $initial_referrer: "https://a.test/?code=1", plan: "/p/not-an-address-field" };
    expect(scrubAddressFields(fields)).toEqual({ $current_url: "https://plan.video/p/[id]", $pathname: "/connect/[id]", $initial_referrer: "https://a.test/", plan: "/p/not-an-address-field" });
  });
});
