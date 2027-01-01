import { CourseInfoData } from "@/data/CourseInfoData"
import { CoreCoursesData } from "@/data/CoreCoursesData"
import { courseCategorizer } from "@/utils/course-categorizer"

const mergedCourses = CourseInfoData.courses.map((course) => {
  // CoreCoursesData has no prefix or leading zeros: "CS0445" is "445" there.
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
