import { safeLoginReturnPath } from "./navigation";
import { describe, expect, it } from "vitest";
import { getAuthenticatedLandingPath, getPrimaryLandingPath, resolveCourseWorkspaceTab } from "./navigation";

describe("primary landing navigation", () => {
  it.each(["admin", "course_manager"] as const)("sends %s users to Subjects", (role) => {
    expect(getPrimaryLandingPath({ roles: [role] })).toBe("/subjects");
  });

  it.each(["teacher", "student"] as const)("sends %s users to Courses", (role) => {
    expect(getPrimaryLandingPath({ roles: [role] })).toBe("/courses");
  });

  it("prioritizes password replacement and then email verification", () => {
    expect(getAuthenticatedLandingPath({ roles: ["student"], mustChangePassword: true, emailVerified: false })).toBe("/change-password");
    expect(getAuthenticatedLandingPath({ roles: ["student"], mustChangePassword: false, emailVerified: false })).toBe("/verify-email");
    expect(getAuthenticatedLandingPath({ roles: ["student"], mustChangePassword: false, emailVerified: true })).toBe("/courses");
  });
});

describe("course workspace navigation", () => {
  it.each(["content", "groupings", "participants", "gradebook", "challenges", "settings"] as const)(
    "opens the %s tab requested by the URL",
    (tab) => {
      expect(resolveCourseWorkspaceTab(tab)).toBe(tab);
    }
  );

  it("keeps the legacy groups URL mapped to participants", () => {
    expect(resolveCourseWorkspaceTab("groups")).toBe("participants");
  });

  it("defaults unknown and missing tabs to course content", () => {
    expect(resolveCourseWorkspaceTab("unknown")).toBe("content");
    expect(resolveCourseWorkspaceTab(null)).toBe("content");
  });
});

it("keeps login return URLs on the current origin after URL normalization", () => {
  for (const target of ["https://untrusted.example", "//untrusted.example", "/\\untrusted.example", "/%5cuntrusted.example", "/%2f%2funtrusted.example", "/\t/untrusted.example"]) {
    expect(safeLoginReturnPath(target, "https://school.example")).toBeNull();
  }
  expect(safeLoginReturnPath("/courses/one?tab=content#item", "https://school.example")).toBe("/courses/one?tab=content#item");
});
