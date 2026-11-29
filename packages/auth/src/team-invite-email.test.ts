import { describe, expect, it } from "vitest";
import { teamInviteEmail } from "./team-invite-email.js";

const acceptUrl = "https://app.example.test/invite/inv-1?x=1&y=2";
const input = {
  inviterName: "Ana Souza",
  organizationName: "ABC Company",
  role: "owner",
  acceptUrl,
};

describe("the invitation e-mail", () => {
  it("is in Portuguese by default, names who invited, the company and the role, and carries the exact link", async () => {
    const mail = await teamInviteEmail("joao@example.test", input);
    expect(mail.to).toBe("joao@example.test");
    expect(mail.subject).toBe("Ana Souza convidou você para ABC Company no Althius");
    expect(mail.text).toContain(
      "convidou você para fazer parte de ABC Company no Althius, como dono.",
    );
    expect(mail.text).toContain("Aceitar convite");
    expect(mail.text).toContain("O convite vale por 7 dias.");
    expect(mail.text).toContain(acceptUrl);
    expect(mail.html).toContain(`href="${acceptUrl.replaceAll("&", "&amp;")}"`);
  });

  it("names the role in Portuguese for the people a company invites", async () => {
    const admin = await teamInviteEmail("a@example.test", { ...input, role: "admin" });
    const member = await teamInviteEmail("b@example.test", { ...input, role: "member" });
    expect(admin.text).toContain("como administrador.");
    expect(member.text).toContain("como editor.");
    const viewer = await teamInviteEmail("c@example.test", { ...input, role: "viewer" });
    expect(viewer.text).toContain("como leitor.");
  });

  it("falls back to a neutral inviter when there is no name", async () => {
    const mail = await teamInviteEmail("joao@example.test", { ...input, inviterName: "" });
    expect(mail.subject.startsWith("Um colega convidou você")).toBe(true);
  });

  it("can be written in English", async () => {
    const mail = await teamInviteEmail("joao@example.test", { ...input, locale: "en" });
    expect(mail.subject).toBe("Ana Souza invited you to ABC Company on Althius");
    expect(mail.text).toContain("invited you to join ABC Company on Althius as owner.");
    expect(mail.text).toContain("Accept invitation");
  });
});
