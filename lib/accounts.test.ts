import { describe, expect, it } from "vitest";
import { branchValue, canManageAccounts, isRole, loginEmail, normalizeUsername, passwordError, usernameError, usernameOf } from "./accounts";

describe("canManageAccounts", () => {
  it("only admins with every branch", () => {
    expect(canManageAccounts({ role: "admin", branch: null })).toBe(true);
    expect(canManageAccounts({ role: "admin", branch: "" })).toBe(true);
    expect(canManageAccounts({ role: "admin", branch: "ALL" })).toBe(true);
    expect(canManageAccounts({ role: "admin", branch: "GLG" })).toBe(false); // franchise admin
    expect(canManageAccounts({ role: "admin", branch: "KS,MS" })).toBe(false);
    expect(canManageAccounts({ role: "dispatcher", branch: null })).toBe(false);
    expect(canManageAccounts({ role: "driver", branch: null })).toBe(false);
  });
});

describe("usernames", () => {
  it("signs in the same way the login page does", () => {
    expect(normalizeUsername("  Ali ")).toBe("ali");
    expect(loginEmail("ali")).toBe("ali@khdelivery.my");
    expect(loginEmail("boss@company.com")).toBe("boss@company.com");
    expect(usernameOf("ali@khdelivery.my")).toBe("ali");
    expect(usernameOf("Boss@Company.com")).toBe("boss@company.com");
    expect(usernameOf(null)).toBe("");
  });
  it("allows letters, numbers, dot, dash and underscore only", () => {
    expect(usernameError("ali")).toBeNull();
    expect(usernameError("ali.b_2-x")).toBeNull();
    expect(usernameError("")).not.toBeNull();
    expect(usernameError("a")).not.toBeNull();
    expect(usernameError("ali bin")).not.toBeNull();
    expect(usernameError("ali@x.com")).not.toBeNull();
    expect(usernameError("ali'--")).not.toBeNull();
  });
});

describe("passwordError", () => {
  it("needs 6 to 72 characters", () => {
    expect(passwordError("12345")).not.toBeNull();
    expect(passwordError("123456")).toBeNull();
    expect(passwordError("x".repeat(73))).not.toBeNull();
  });
});

describe("isRole", () => {
  it("only the three roles", () => {
    expect(isRole("driver")).toBe(true);
    expect(isRole("admin")).toBe(true);
    expect(isRole("superuser")).toBe(false);
    expect(isRole(null)).toBe(false);
  });
});

describe("branchValue", () => {
  it("none ticked → every branch (null); several → KS,MS", () => {
    expect(branchValue([])).toEqual({ branch: null });
    expect(branchValue(["ks", "MS", "KS"])).toEqual({ branch: "KS,MS" });
  });
  it("refuses a branch that doesn't exist (incl. ALL, which is 'none ticked')", () => {
    expect(branchValue(["XX"])).toHaveProperty("error");
    expect(branchValue(["ALL"])).toHaveProperty("error");
  });
});
