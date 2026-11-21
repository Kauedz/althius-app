import { describe, expect, it } from "vitest";
import {
  hasEnoughPeople,
  mergeMembers,
  preferMobilePhone,
  preferPersonalEmail,
} from "./committee-members.js";

describe("committee members", () => {
  it("prefers a personal e-mail and a mobile phone, with the professional ones as the fallback", () => {
    expect(preferPersonalEmail(["ana@acme.com.br", "ana@gmail.com"])).toBe("ana@gmail.com");
    expect(preferPersonalEmail([undefined, "ana@acme.com.br"])).toBe("ana@acme.com.br");
    expect(preferPersonalEmail([undefined, "nope"])).toBeUndefined();
    expect(preferMobilePhone(["+55 11 3000-0000", "+55 11 99999-0000"])).toBe("+55 11 99999-0000");
    expect(preferMobilePhone(["(11) 3000-0000"])).toBe("(11) 3000-0000");
  });

  it("merges by LinkedIn, then e-mail, then name, filling only what is missing", () => {
    const merged = mergeMembers(
      [
        {
          fullName: "Ana Souza",
          linkedinUrl: "https://www.linkedin.com/in/ana/",
          email: "ana@gmail.com",
        },
        { fullName: "Bruno Lima", email: "bruno@acme.com.br" },
      ],
      [
        {
          fullName: "Ana S.",
          linkedinUrl: "https://linkedin.com/in/ana",
          email: "ana@acme.com.br",
          phone: "+5511999990000",
        },
        { fullName: "B. Lima", email: "BRUNO@acme.com.br", title: "Diretor" },
        { fullName: "Carla Dias", title: "Gerente" },
        { fullName: "Ana Souza", linkedinUrl: "https://linkedin.com/in/outra-ana" },
      ],
    );
    expect(merged).toEqual([
      {
        fullName: "Ana Souza",
        linkedinUrl: "https://www.linkedin.com/in/ana/",
        email: "ana@gmail.com",
        phone: "+5511999990000",
      },
      { fullName: "Bruno Lima", email: "bruno@acme.com.br", title: "Diretor" },
      { fullName: "Carla Dias", title: "Gerente" },
      { fullName: "Ana Souza", linkedinUrl: "https://linkedin.com/in/outra-ana" },
    ]);
  });

  it("says when a list is enough", () => {
    const people = [{ fullName: "A", email: "a@x.com" }, { fullName: "B" }];
    expect(hasEnoughPeople(people, 2, (m) => Boolean(m.email))).toBe(true);
    expect(hasEnoughPeople(people, 3, (m) => Boolean(m.email))).toBe(false);
  });
});
