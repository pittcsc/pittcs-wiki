import courseIds from "@/data/course-ids.json"
import { cleanCourseId } from "@/utils/course-namer"
import Link from "@/components/Link"

type CourseLinkProps = {
  id: any
}

const CourseLink = ({ id }: CourseLinkProps) => {
  if (!id || typeof id !== "string") return null
  const cleanedId = cleanCourseId(id)
  if (courseIds.includes(id)) {
    return <Link href={`/courses/${id}`}>{cleanedId}</Link>
  } else {
    return (
      <a
        target="_blank"
        rel="noopener noreferrer"
        href={`https://www.google.com/search?q=${cleanedId} pitt`}
      >
        {cleanedId}
      </a>
    )
  }
}

export default CourseLink
