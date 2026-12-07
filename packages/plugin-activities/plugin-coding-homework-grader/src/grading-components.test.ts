import { describe, expect, it } from "vitest";
import { componentWeight, homeworkComponents, selectedComponents, setHomeworkComponentPoints, toggleHomeworkComponent } from "./grading-components";
import { defaultHomeworkGrading, homeworkGradingSchema } from "./rubric";

describe("independent homework components", () => {
  for (let mask = 0; mask < 8; mask++) {
    it(`saves and reloads selection ${mask} with empty rubrics and suites`, () => {
      let policy = defaultHomeworkGrading();
      for (const [i, key] of homeworkComponents.entries()) {
        policy = toggleHomeworkComponent(policy, key, Boolean(mask & (1 << i)), true);
      }
      const stored = homeworkGradingSchema.parse(JSON.parse(JSON.stringify(policy)));
      const selection = selectedComponents(stored, true);
      const points = homeworkComponents.map(key => stored[componentWeight[key]]);
      expect(stored.enabled).toBe(mask !== 0);
      expect(points.reduce((sum, n) => sum + n, 0)).toBe(mask ? 100 : 0);
      homeworkComponents.forEach((key, i) => {
        expect(selection[key]).toBe(Boolean(mask & (1 << i)));
        if (!selection[key]) expect(points[i]).toBe(0);
      });
    });
  }
  it("never reactivates disabled components when points change or questions turn off", () => {
    let policy = toggleHomeworkComponent(defaultHomeworkGrading(), "tests", true, true);
    policy = toggleHomeworkComponent(policy, "questions", true, true);
    policy = setHomeworkComponentPoints(policy, "tests", 90, true);
    expect(policy).toMatchObject({ testWeightPercent: 90, questionsWeightPercent: 10, codeWeightPercent: 0 });
    policy = toggleHomeworkComponent(policy, "questions", false, true);
    expect(policy).toMatchObject({ testWeightPercent: 100, questionsWeightPercent: 0, codeWeightPercent: 0 });
    expect(toggleHomeworkComponent(policy, "tests", false, false).enabled).toBe(false);
  });
});
