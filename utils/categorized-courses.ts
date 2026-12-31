import { CourseInfoData } from "@/data/CourseInfoData"
import { CoreCoursesData } from "@/data/CoreCoursesData"
import { courseCategorizer } from "@/utils/course-categorizer"

// Merge CoreCoursesData into CourseInfoData
const mergedCourses = CourseInfoData.courses.map((course) => {
  // Try to find matching core course data
  // CoreCoursesData keys are like "401", "445" etc.
  // course.id is like "CS0401", "CS0445"
  // We need to extract the number part and remove leading zeros (e.g. "CS0445" -> "445")
  const courseNumber = parseInt(course.id.replace(/\D/g, ""), 10).toString()
  const coreData = CoreCoursesData[courseNumber]

  if (coreData) {
    return {
      ...course,
      description: coreData.description || course.description,
      instructors: coreData.instructors,
    }
  }
  return course
})

// Imported by the client component rather than passed to it as props: the course
// data is already in that page's (immutable, cached) JS bundle, and props would
// be serialised into the no-store HTML again on every request.
export const categorizedCourses = courseCategorizer(mergedCourses)
