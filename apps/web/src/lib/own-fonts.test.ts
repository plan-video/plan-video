import { isFamilyName } from "@plan.video/runtime";
import { describe, expect, it, vi } from "vitest";

vi.mock("@/lib/cloud-storage", () => ({}));

const { familyFor, fontType, syncPlan } = await import("./own-fonts");

describe("familyFor", () => {
  it("names a font after its file", () => {
    expect(familyFor("Gilroy-ExtraBold.otf", [])).toBe("Gilroy-ExtraBold");
    expect(familyFor("my_cool font.woff2", [])).toBe("my cool font");
  });

  it("never takes a name another face on the page has", () => {
    expect(familyFor("Inter.ttf", ["Inter"])).toBe("Inter-2");
    expect(familyFor("inter.ttf", ["Inter", "Inter-2"])).toBe("inter-3");
    expect(familyFor("serif.ttf", [])).toBe("serif-2");
  });

  it("gives a name a canvas reads without quotes, whatever the file is called", () => {
    for (const name of ["Font Awesome 6 Free.otf", "(1) Gilroy.ttf", "日本語.ttf", ".ttf", "a\"; 900 40px serif.woff", "x".repeat(200) + ".ttf"]) {
      expect(isFamilyName(familyFor(name, []))).toBe(true);
    }
    expect(familyFor("Font Awesome 6 Free.otf", [])).toBe("Font Awesome-6 Free");
    expect(familyFor("日本語.ttf", [])).toBe("Font");
  });
});

describe("syncPlan", () => {
  it("fetches fonts added on another device and sends up ones only this device has", () => {
    expect(syncPlan([{ family: "Gilroy" }, { family: "Kept", saved: true }], ["Kept", "From Laptop"])).toEqual({
      download: ["From Laptop"],
      upload: ["Gilroy"],
      markSaved: [],
      drop: [],
    });
  });

  it("drops a font removed on another device instead of sending it up again", () => {
    expect(syncPlan([{ family: "Removed", saved: true }], [])).toMatchObject({ upload: [], drop: ["Removed"] });
  });

  it("marks a font whose upload landed without being noted, so a later removal elsewhere still reaches it", () => {
    expect(syncPlan([{ family: "Landed" }], ["Landed"])).toMatchObject({ upload: [], markSaved: ["Landed"], download: [] });
  });
});

describe("fontType", () => {
  const head = (text: string) => Uint8Array.from(text, (char) => char.charCodeAt(0));
  it("knows a font by its first bytes, whatever the file is called", () => {
    expect(fontType(head("wOF2"))).toBe("font/woff2");
    expect(fontType(head("wOFF"))).toBe("font/woff");
    expect(fontType(head("OTTO"))).toBe("font/otf");
    expect(fontType(Uint8Array.of(0, 1, 0, 0))).toBe("font/ttf");
    expect(fontType(head("true"))).toBe("font/ttf");
  });

  it("turns away anything else", () => {
    expect(fontType(head("<svg"))).toBeNull();
    expect(fontType(head("ttcf"))).toBeNull();
    expect(fontType(new Uint8Array())).toBeNull();
  });
});
