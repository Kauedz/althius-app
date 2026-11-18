import { CONNECTOR_AUTH_UNAVAILABLE, MCP_OAUTH_CLIENT_REQUIRED } from "@althius/contracts";
import { MODEL_IMAGE_INPUT_ERROR } from "@althius/core";
import { describe, expect, it } from "vitest";
import { authErrorText, errorText } from "./user-error";

describe("authErrorText", () => {
  it("maps PASSWORD_AUTH_DISABLED before the server message", () => {
    expect(
      authErrorText({ code: "PASSWORD_AUTH_DISABLED", message: "Server message" }, "Fallback"),
    ).toBe("Password sign-in is turned off on this server");
  });

  it("maps email code failures", () => {
    expect(authErrorText({ code: "INVALID_OTP", message: "Invalid OTP" }, "Fallback")).toBe(
      "Invalid code",
    );
    for (const code of ["OTP_EXPIRED", "TOO_MANY_ATTEMPTS"]) {
      expect(authErrorText({ code, message: "Server message" }, "Fallback")).toBe(
        "Request a new code",
      );
    }
  });

  it("replaces Better Auth's raw too-long password message with the limit", () => {
    expect(
      authErrorText({ code: "PASSWORD_TOO_LONG", message: "Password too long" }, "Fallback"),
    ).toBe("Password must be 128 characters or fewer");
  });

  it("maps INVALID_EMAIL_OR_PASSWORD and INVALID_PASSWORD to translated messages", () => {
    expect(
      authErrorText(
        { code: "INVALID_EMAIL_OR_PASSWORD", message: "Invalid email or password" },
        "Fallback",
      ),
    ).toBe("Invalid email or password");
    expect(authErrorText({ code: "INVALID_EMAIL_OR_PASSWORD" }, "Fallback")).toBe(
      "Invalid email or password",
    );
    expect(authErrorText({ message: "Invalid email or password" }, "Fallback")).toBe(
      "Invalid email or password",
    );
    expect(
      authErrorText({ code: "INVALID_PASSWORD", message: "Invalid password" }, "Fallback"),
    ).toBe("Invalid password");
    expect(authErrorText({ code: "INVALID_PASSWORD" }, "Fallback")).toBe("Invalid password");
    expect(authErrorText({ message: "Invalid password" }, "Fallback")).toBe("Invalid password");
  });

  it("falls back to translated copy for unknown server error codes", () => {
    expect(
      authErrorText(
        { code: "UNKNOWN_SERVER_CODE", message: "Raw server error" },
        "Translated fallback",
      ),
    ).toBe("Translated fallback");
  });

  it("keeps messages from older servers", () => {
    expect(authErrorText({ message: "Registration is closed" }, "Fallback")).toBe(
      "Registration is closed",
    );
  });
});

it("recognizes image compatibility errors from old clients and new servers", () => {
  expect(errorText(new Error(MODEL_IMAGE_INPUT_ERROR))).toBe(MODEL_IMAGE_INPUT_ERROR);
  expect(errorText(`  ${MODEL_IMAGE_INPUT_ERROR}  `)).toBe(MODEL_IMAGE_INPUT_ERROR);
});

it("shows copy for an app whose auth is not set up, never the provider response", () => {
  const error = Object.assign(new Error('400 {"error":{"slug":"ToolRouterV2_NoManagedAuth"}}'), {
    code: CONNECTOR_AUTH_UNAVAILABLE,
  });
  expect(errorText(error, "Could not connect")).toBe(
    "This app needs its own sign-in setup to connect.",
  );
});

it("asks for an OAuth client ID when the server cannot register one", () => {
  const error = Object.assign(new Error("Incompatible auth server"), {
    code: MCP_OAUTH_CLIENT_REQUIRED,
  });
  expect(errorText(error, "Could not sign in")).toBe("Needs an OAuth client ID");
});
