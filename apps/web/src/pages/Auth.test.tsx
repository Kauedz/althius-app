// @vitest-environment jsdom
import type { ReactNode } from "react";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { authClient } from "../lib/auth";
import type { AuthCapabilities } from "../lib/auth-capabilities";
import { fetchAuthCapabilities } from "../lib/auth-capabilities";
import { clearSpaceSelection } from "../lib/rpc";
import { AuthPage } from "./Auth";

vi.mock("@lingui/react/macro", () => ({
  useLingui: () => ({
    t: (strings: TemplateStringsArray | { message: string }, ...values: unknown[]) =>
      "message" in strings
        ? strings.message
        : strings.reduce((text, part, index) => text + part + (values[index] ?? ""), ""),
  }),
  Trans: ({ children }: { children: ReactNode }) => children,
}));
vi.mock("@althius/ui-web", () => ({
  AlthiusLogo: ({ className }: { className?: string }) => (
    <svg role="img" aria-label="Althius" className={className} />
  ),
  Button: ({
    children,
    variant,
    size,
    ...props
  }: React.ComponentProps<"button"> & { variant?: string; size?: string }) => (
    <button data-variant={variant ?? "default"} data-size={size} {...props}>
      {children}
    </button>
  ),
  Input: (props: React.ComponentProps<"input">) => <input {...props} />,
  InputOTP: ({
    maxLength,
    onChange,
    onComplete,
    children: _children,
    ...props
  }: Omit<React.ComponentProps<"input">, "onChange"> & {
    onChange: (value: string) => void;
    onComplete?: (value: string) => void;
  }) => (
    <input
      {...props}
      data-otp=""
      onChange={(event) => {
        onChange(event.target.value);
        if (event.target.value.length === maxLength) onComplete?.(event.target.value);
      }}
    />
  ),
  InputOTPGroup: () => null,
  InputOTPSlot: () => null,
  Label: ({ children, htmlFor, ...props }: React.ComponentProps<"label">) => (
    <label htmlFor={htmlFor} {...props}>
      {children}
    </label>
  ),
}));
vi.mock("../lib/auth-capabilities", () => ({ fetchAuthCapabilities: vi.fn() }));
vi.mock("../lib/auth", () => ({
  authClient: {
    signIn: { social: vi.fn(async () => ({})), email: vi.fn(), emailOtp: vi.fn() },
    emailOtp: { sendVerificationOtp: vi.fn() },
    requestPasswordReset: vi.fn(async () => ({ data: {}, error: null })),
  },
}));
vi.mock("../lib/rpc", () => ({ clearSpaceSelection: vi.fn() }));
const capabilities: AuthCapabilities = {
  passwordAuth: false,
  sso: { name: "Example", availability: "unavailable" },
  passwordReset: false,
  resetUrl: null,
};
let host: HTMLDivElement;
let root: ReturnType<typeof createRoot>;
beforeEach(() => {
  vi.clearAllMocks();
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});
afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
  vi.restoreAllMocks();
  delete window.althiusDesktop;
});
async function render(mode: "in" | "up" | "forgot" = "in", at = "/") {
  await act(async () =>
    root.render(
      <MemoryRouter initialEntries={[at]}>
        <AuthPage mode={mode} />
      </MemoryRouter>,
    ),
  );
}
async function enter(input: Element | null, value: string) {
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, value);
    input!.dispatchEvent(new Event("input", { bubbles: true }));
  });
}
function button(text: string) {
  return [...host.querySelectorAll("button")].find((button) => button.textContent === text)!;
}
async function submit() {
  await act(async () => {
    host.querySelector("form")!.requestSubmit();
  });
}
it.each(["in", "up", "forgot"] as const)(
  "stays blank while capabilities load on %s",
  async (mode) => {
    vi.mocked(fetchAuthCapabilities).mockReturnValue(new Promise(() => undefined));
    await render(mode);
    expect(host.querySelector("input")).toBeNull();
    expect(host.textContent).toBe("");
    expect(host.querySelector("form")).toBeNull();
  },
);
it.each(["in", "up"] as const)("offers SSO and hides credentials on %s", async (mode) => {
  vi.mocked(fetchAuthCapabilities).mockResolvedValue(capabilities);
  await render(mode);
  expect(host.textContent).toContain("Continue with Example");
  expect(host.querySelector("input")).toBeNull();
  const sso = host.querySelector("button")!;
  expect(sso.dataset.variant).toBe("default");
  expect(sso.className).toContain("w-full");
});
it("retries failed capabilities without exposing a password form", async () => {
  vi.mocked(fetchAuthCapabilities)
    .mockRejectedValueOnce(new Error())
    .mockResolvedValueOnce(capabilities);
  await render();
  expect(host.textContent).toContain("Could not load sign-in options");
  expect(host.querySelector("input")).toBeNull();
  const retry = [...host.querySelectorAll("button")].find(
    (button) => button.textContent === "Retry",
  )!;
  await act(async () => retry.click());
  expect(fetchAuthCapabilities).toHaveBeenCalledTimes(2);
  expect(host.textContent).toContain("Continue with Example");
});
it.each(["in", "up"] as const)("puts quiet SSO below the primary action on %s", async (mode) => {
  vi.mocked(fetchAuthCapabilities).mockResolvedValue({ ...capabilities, passwordAuth: true });
  await render(mode);
  const email = host.querySelector('input[name="email"]')!;
  const password = host.querySelector('input[type="password"]')!;
  const submit = host.querySelector('button[type="submit"]')!;
  const sso = [...host.querySelectorAll("button")].find(
    (button) => button.textContent === "Continue with Example",
  )!;
  for (const [first, second] of [
    [email, password],
    [password, submit],
    [submit, sso],
  ] as const) {
    expect(first.compareDocumentPosition(second) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  }
  expect(submit.getAttribute("data-variant")).toBe("default");
  expect(sso.dataset.variant).toBe("link");
  expect(sso.dataset.size).toBe("sm");
});

it("hides SSO in password recovery", async () => {
  vi.mocked(fetchAuthCapabilities).mockResolvedValue({ ...capabilities, passwordAuth: true });
  await render("forgot");
  expect(host.textContent).not.toContain("Continue with Example");
});

it("selects a non-redirecting SSO request on desktop", async () => {
  vi.spyOn(window, "open").mockReturnValue({ close: vi.fn() } as unknown as Window);
  window.althiusDesktop = {} as NonNullable<Window["althiusDesktop"]>;
  vi.mocked(fetchAuthCapabilities).mockResolvedValue(capabilities);
  vi.mocked(authClient.signIn.social).mockResolvedValue({
    data: null,
    error: { message: "Unavailable", status: 503, statusText: "Unavailable" },
  });
  await render();
  const button = Array.from(host.querySelectorAll("button")).find((button) =>
    button.textContent?.includes("Continue with"),
  );
  expect(button).toBeDefined();
  await act(async () => button!.click());
  expect(authClient.signIn.social).toHaveBeenCalledWith(
    expect.objectContaining({ provider: "oidc", disableRedirect: true }),
  );
});

it("keeps SSO available for retry while an authorization request is pending", async () => {
  vi.mocked(fetchAuthCapabilities).mockResolvedValue(capabilities);
  vi.mocked(authClient.signIn.social).mockReturnValue(new Promise(() => undefined));
  await render();
  const button = Array.from(host.querySelectorAll("button")).find((button) =>
    button.textContent?.includes("Continue with"),
  )!;
  await act(async () => button.click());
  expect(button.disabled).toBe(false);
  await act(async () => button.click());
  expect(authClient.signIn.social).toHaveBeenCalledTimes(2);
});

const codeCapabilities: AuthCapabilities = {
  ...capabilities,
  sso: null,
  passwordAuth: true,
  emailCode: true,
};

it("signs in with an emailed code when the password is blank", async () => {
  vi.mocked(fetchAuthCapabilities).mockResolvedValue(codeCapabilities);
  vi.mocked(authClient.emailOtp.sendVerificationOtp).mockResolvedValue({
    data: { success: true },
    error: null,
  } as never);
  vi.mocked(authClient.signIn.emailOtp).mockResolvedValue({ data: {}, error: null } as never);
  await render();
  await enter(host.querySelector('input[name="email"]'), " person@example.com ");
  expect(host.querySelector('button[type="submit"]')!.textContent).toBe("Continue");
  await submit();
  expect(authClient.emailOtp.sendVerificationOtp).toHaveBeenCalledWith({
    email: "person@example.com",
    type: "sign-in",
  });
  expect(host.querySelector("h1")!.textContent).toBe("Check your email");
  const code = host.querySelector('input[aria-label="Code"]')!;
  expect(code.getAttribute("autocomplete")).toBe("one-time-code");
  await enter(code, "123456");
  expect(authClient.signIn.emailOtp).toHaveBeenCalledWith({
    email: "person@example.com",
    otp: "123456",
    name: undefined,
  });
  // The session refetch moves a signed-in user on; until then the form stays busy.
  expect(clearSpaceSelection).toHaveBeenCalled();
  expect(button("Working…").disabled).toBe(true);
});

it("names a new account and keeps the email when going back from the code", async () => {
  vi.mocked(fetchAuthCapabilities).mockResolvedValue(codeCapabilities);
  vi.mocked(authClient.emailOtp.sendVerificationOtp).mockResolvedValue({
    data: { success: true },
    error: null,
  } as never);
  vi.mocked(authClient.signIn.emailOtp)
    .mockResolvedValueOnce({
      data: null,
      error: { code: "INVALID_OTP", message: "Invalid OTP", status: 400, statusText: "" },
    } as never)
    .mockResolvedValueOnce({ data: {}, error: null } as never);
  await render("up");
  await enter(host.querySelector('input[name="name"]'), "Ada");
  await enter(host.querySelector('input[name="email"]'), "ada@example.com");
  await submit();
  await enter(host.querySelector('input[aria-label="Code"]'), "111111");
  expect(host.querySelector('[role="alert"]')!.textContent).toBe("Invalid code");
  await act(async () => button("Back").click());
  expect(host.querySelector<HTMLInputElement>('input[name="email"]')!.value).toBe(
    "ada@example.com",
  );
  await submit();
  expect(authClient.emailOtp.sendVerificationOtp).toHaveBeenCalledTimes(2);
  await enter(host.querySelector('input[aria-label="Code"]'), "222222");
  expect(authClient.signIn.emailOtp).toHaveBeenLastCalledWith({
    email: "ada@example.com",
    otp: "222222",
    name: "Ada",
  });
  // The session refetch moves a signed-in user on; until then the form stays busy.
  expect(clearSpaceSelection).toHaveBeenCalled();
  expect(button("Working…").disabled).toBe(true);
});

it("sends the code on the first Continue but never submits an unfinished code", async () => {
  vi.mocked(fetchAuthCapabilities).mockResolvedValue(codeCapabilities);
  vi.mocked(authClient.emailOtp.sendVerificationOtp).mockResolvedValue({
    data: { success: true },
    error: null,
  } as never);
  await render();
  await enter(host.querySelector('input[name="email"]'), "person@example.com");
  expect(host.querySelector<HTMLButtonElement>('button[type="submit"]')!.disabled).toBe(false);
  await submit();
  expect(authClient.emailOtp.sendVerificationOtp).toHaveBeenCalledTimes(1);
  const continueButton = host.querySelector<HTMLButtonElement>('button[type="submit"]')!;
  expect(continueButton.disabled).toBe(true);
  await submit();
  await enter(host.querySelector('input[aria-label="Code"]'), "12345");
  expect(continueButton.disabled).toBe(true);
  await submit();
  expect(authClient.signIn.emailOtp).not.toHaveBeenCalled();
  expect(authClient.emailOtp.sendVerificationOtp).toHaveBeenCalledTimes(1);
});

it("offers a button to sign in with a code, even with a password typed", async () => {
  vi.mocked(fetchAuthCapabilities).mockResolvedValue(codeCapabilities);
  vi.mocked(authClient.emailOtp.sendVerificationOtp).mockResolvedValue({
    data: { success: true },
    error: null,
  } as never);
  await render();
  await enter(host.querySelector('input[name="email"]'), "person@example.com");
  await enter(host.querySelector('input[type="password"]'), "example-password");
  await act(async () => button("Sign in with a code").click());
  expect(authClient.emailOtp.sendVerificationOtp).toHaveBeenCalledWith({
    email: "person@example.com",
    type: "sign-in",
  });
  expect(authClient.signIn.email).not.toHaveBeenCalled();
  expect(host.querySelector("h1")!.textContent).toBe("Check your email");
});

it("asks for the email before sending a code", async () => {
  vi.mocked(fetchAuthCapabilities).mockResolvedValue(codeCapabilities);
  await render();
  await act(async () => button("Sign in with a code").click());
  expect(host.querySelector('[role="alert"]')!.textContent).toBe("Enter your email");
  expect(authClient.emailOtp.sendVerificationOtp).not.toHaveBeenCalled();
});

it("has no sign-up link, except to create a password from an invitation", async () => {
  vi.mocked(fetchAuthCapabilities).mockResolvedValue(codeCapabilities);
  await render("in");
  expect(host.querySelector('a[href^="/sign-up"]')).toBeNull();
  await act(async () => root.unmount());
  root = createRoot(host);
  await render("in", "/sign-in?next=%2Finvite%2Fabc");
  expect(host.querySelector('a[href^="/sign-up"]')!.getAttribute("href")).toBe(
    "/sign-up?next=%2Finvite%2Fabc",
  );
});

it("signs in with a typed password and emails a code when it is blank", async () => {
  vi.mocked(fetchAuthCapabilities).mockResolvedValue(codeCapabilities);
  vi.mocked(authClient.signIn.email).mockResolvedValue({ data: {}, error: null } as never);
  await render();
  const password = host.querySelector<HTMLInputElement>('input[type="password"]')!;
  expect(password.required).toBe(false);
  expect(host.querySelector('button[type="submit"]')!.textContent).toBe("Continue");
  expect(host.textContent).not.toContain("Use password");
  await enter(host.querySelector('input[name="email"]'), "person@example.com");
  await enter(password, "example-password");
  expect(host.querySelector('button[type="submit"]')!.textContent).toBe("Sign in");
  await submit();
  expect(authClient.signIn.email).toHaveBeenCalledWith({
    email: "person@example.com",
    password: "example-password",
  });
  expect(authClient.emailOtp.sendVerificationOtp).not.toHaveBeenCalled();
});

it("leaves the password form unchanged without email codes", async () => {
  vi.mocked(fetchAuthCapabilities).mockResolvedValue({ ...codeCapabilities, emailCode: false });
  await render();
  expect(host.querySelector('input[type="password"]')).not.toBeNull();
  expect(host.querySelector<HTMLInputElement>('input[type="password"]')!.required).toBe(true);
  expect(host.querySelector('button[type="submit"]')!.textContent).toBe("Sign in");
});

it("validates empty email and password locally without calling server", async () => {
  vi.mocked(fetchAuthCapabilities).mockResolvedValue({ ...capabilities, passwordAuth: true });
  await render("in");
  await submit();
  expect(host.querySelector('[role="alert"]')!.textContent).toBe("Enter your email");
  expect(authClient.signIn.email).not.toHaveBeenCalled();

  await enter(host.querySelector('input[name="email"]'), "ada@example.test");
  await submit();
  expect(host.querySelector('[role="alert"]')!.textContent).toBe("Enter your password");
  expect(authClient.signIn.email).not.toHaveBeenCalled();
});

it("shows forgot password link whenever passwordAuth is active", async () => {
  vi.mocked(fetchAuthCapabilities).mockResolvedValue({
    ...capabilities,
    passwordAuth: true,
    passwordReset: false,
  });
  await render("in");
  const link = host.querySelector('a[href="/forgot-password"]');
  expect(link).not.toBeNull();
  expect(link!.textContent).toBe("Forgot password?");
});

it("informs user if account exists after requesting password reset", async () => {
  vi.mocked(fetchAuthCapabilities).mockResolvedValue({ ...capabilities, passwordAuth: true });
  await render("forgot");
  await enter(host.querySelector('input[name="email"]'), "ada@example.test");
  await submit();
  expect(authClient.requestPasswordReset).toHaveBeenCalledWith({
    email: "ada@example.test",
    redirectTo: "http://localhost:3000/reset-password",
  });
  expect(host.textContent).toContain("If an account exists for this email, we sent a reset link.");
  expect(host.querySelector('a[href="/sign-in"]')).not.toBeNull();
});

it("tells an e-mail that is not approved it is on the waiting list, asking for no code, and lets it go back", async () => {
  vi.mocked(fetchAuthCapabilities).mockResolvedValue(codeCapabilities);
  vi.mocked(authClient.emailOtp.sendVerificationOtp).mockResolvedValue({
    data: null,
    error: { code: "EMAIL_NOT_ALLOWED", message: "Email is not allowed to register" },
  } as never);
  await render();
  await enter(host.querySelector('input[name="email"]'), "stranger@example.com");
  await submit();
  expect(host.querySelector("h1")!.textContent).toBe("You’re on the waiting list");
  expect(host.textContent).toContain("Access is by approval only.");
  expect(host.querySelector('input[aria-label="Code"]')).toBeNull();
  expect(host.querySelector('[role="alert"]')).toBeNull();
  await act(async () => button("Back").click());
  expect(host.querySelector('input[name="email"]')).not.toBeNull();
});

it("tells a refused sign-up the same, and a provider that sends the person back with the same reason", async () => {
  vi.mocked(fetchAuthCapabilities).mockResolvedValue({ ...capabilities, passwordAuth: true });
  vi.mocked(authClient.signIn.email).mockResolvedValue({
    data: null,
    error: { code: "EMAIL_NOT_ALLOWED" },
  } as never);
  await render();
  await enter(host.querySelector('input[name="email"]'), "stranger@example.com");
  await enter(host.querySelector('input[name="password"]'), "a-long-enough-password");
  await submit();
  expect(host.querySelector("h1")!.textContent).toBe("You’re on the waiting list");

  await act(async () => root.render(null));
  await render("in", "/sign-in?error=EMAIL_NOT_ALLOWED");
  expect(host.querySelector("h1")!.textContent).toBe("You’re on the waiting list");
});
