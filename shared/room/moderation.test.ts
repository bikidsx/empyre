import { describe, expect, test } from "bun:test";
import { checkChat, cleanName, RateLimit, RepeatGuard } from "./moderation";
import { tidyText } from "./names";

const said = (text: string) => {
  const result = checkChat(text);
  return result.ok ? result.text : null;
};

describe("chat", () => {
  test("ordinary talk is untouched, in any language", () => {
    for (const text of ["hey, want to dance?", "नमस्ते दोस्त", "Привет всем!", "gg 👨‍👩‍👧 nice shot", "I assessed the classic Scunthorpe grape", "meet at 10:30?", "3-2-1 go"]) {
      expect(said(text)).toBe(text);
    }
  });

  test("everyday swearing passes, harsher words are hidden", () => {
    expect(said("holy shit what a shot")).toBe("holy shit what a shot");
    expect(said("you cunt")).toBe("you ••••");
  });

  test("links are removed, including disguised ones", () => {
    for (const text of ["go to https://evil.example/x", "www.evil.example now", "join evil.gg/abc", "evil dot com", "evil(dot)com"]) {
      expect(said(text)).toContain("[link removed]");
    }
  });

  test("contact details are removed", () => {
    expect(said("mail me at a.b@c.org ok")).toBe("mail me at [contact removed] ok");
    expect(said("call +44 7700 900123 now")).toBe("call [number removed] now");
    expect(said("0 7 7 0 0 9 0 0")).toBe("[number removed]");
  });

  test("long, empty and layout-breaking messages are tamed", () => {
    expect(said("a".repeat(900))!.length).toBe(160);
    expect(said("   \u200b\u202e ")).toBeNull();
    expect(tidyText("h\u0301\u0301\u0301\u0301\u0301\u0301i").length).toBeLessThan(6);
    expect(tidyText("line\nbreak\ttab")).toBe("line break tab");
  });

  test("cutting a long message never splits an emoji", () => {
    expect(said("😀".repeat(200))).toBe("😀".repeat(160));
  });
});

describe("names", () => {
  test("real names pass", () => {
    for (const name of ["Ada", "José", "Bob_99", "O'Neil", "王伟", "Ann-Marie"]) expect(cleanName(name)).toBe(name);
  });

  test("markup is stripped and length is limited", () => {
    expect(cleanName("<b>Ada</b>")).toBe("bAdab");
    expect(cleanName("x".repeat(50))).toHaveLength(16);
  });

  test("empty, rude and staff-like names are refused", () => {
    for (const name of ["", " ", "!", "a", "shithead", "Admin", "moderator 1", "Empyre", "bot"]) expect(cleanName(name)).toBeNull();
  });
});

test("the rate limit blocks a burst, then lets you talk again", () => {
  const limit = new RateLimit(3, 1000);
  expect([0, 1, 2, 3].map((t) => limit.allow(t))).toEqual([true, true, true, false]);
  expect(limit.allow(1001)).toBe(true);
});

test("the same line is allowed twice, then ignored", () => {
  const guard = new RepeatGuard();
  expect(["hi", "HI!", "hi", "hello", "hi"].map((text, i) => guard.allow(text, i))).toEqual([true, true, false, true, true]);
});
