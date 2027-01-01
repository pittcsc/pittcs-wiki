import { CourseInfoData } from "@/data/CourseInfoData"
import courseIds from "@/data/course-ids.json"

// Both files are written by scripts/update-courses.ts. If they drift apart,
// middleware would 404 a course that exists (or let through one that doesn't).
it("course-ids.json lists exactly the courses in CourseInfoData", () => {
  expect(courseIds).toEqual(CourseInfoData.courses.map(({ id }) => id))
})
