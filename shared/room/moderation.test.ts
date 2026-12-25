import { describe, expect, test } from "bun:test";
import { checkChat, cleanName, RateLimit, RepeatGuard } from "./moderation";
import { shapeOf, tidyText } from "./names";

const said = (text: string) => {
  const result = checkChat(text);
  return result.ok ? result.text : null;
};

describe("chat", () => {
  test("ordinary talk is untouched, in any language", () => {
    for (const text of ["hey, want to dance?", "नमस्ते दोस्त", "Привет всем!", "gg 👨‍👩‍👧 nice shot", "I assessed the classic Scunthorpe grape", "meet at 10:30?", "3-2-1 go", "می\u200cخواهم", "I ❤️ this 🏳️‍🌈"]) {
      expect(said(text)).toBe(text);
    }
  });

  test("everyday swearing passes, harsher words are hidden", () => {
    expect(said("holy shit what a shot")).toBe("holy shit what a shot");
    expect(said("you cunt")).toBe("you ••••");
  });

  test("invisible characters and fancy letters don't get a word past the filter", () => {
    for (const hidden of ["\ufe0f", "\u034f", "\u3164", "\u200b", "\u00ad", "\u200d"]) expect(said(`you cu${hidden}nt`)).toBe("you ••••");
    expect(said("you 𝓬𝓾𝓷𝓽")).toBe("you ••••");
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

  test("empty, blank and rude names are refused", () => {
    for (const name of ["", " ", "!", "a", "shithead", "\u3164\u3164", "\u2800\u2800\u2800"]) expect(cleanName(name)).toBeNull();
  });

  test("nobody can pose as staff, however they spell it", () => {
    for (const name of [
      "Admin", "Administrator", "Admin1", "The Admin", "xXadminXx", "4dm1n", "\u0410dmin", "A.d.m.i.n", "moderator 1", "Moderators", "Mod", "Mod_2", "mods",
      "Empyre", "Empyre_Staff", "EmpyreTeam", "Official Ada", "staff", "Support", "bot", "Vex bot",
    ]) expect(cleanName(name)).toBeNull();
  });

  test("names that only contain such a word by chance are fine", () => {
    for (const name of ["Modesty", "Badminton Bo", "Abbot", "Robot Rick", "Stafford", "Empyrean", "Dev", "Commodore"]) expect(cleanName(name)).toBe(name);
  });

  test("names that look the same count as the same", () => {
    for (const twin of ["ada", "ADA", "\u0410da", "Ad\u0430", "A.d.a", "Ádá", "4da"]) expect(shapeOf(twin)).toBe(shapeOf("Ada"));
    expect(tidyText("Ada\ufe0f")).toBe("Ada");
    expect(shapeOf("Ada")).not.toBe(shapeOf("Ida"));
    expect(shapeOf("王伟")).not.toBe(shapeOf("王芳"));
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
