import Link from "@/components/Link"
import CourseListing from "@/components/Courses/CourseListing"
import Breadcrumb from "@/components/Breadcrumb"

export default function CoursesPage() {
  return (
    <>
      <Breadcrumb slug="courses" />
      <h1>Courses</h1>
      <p>
        If you are new to the CS classes,{" "}
        <span className="scheduling-guide-highlight">
          we suggest viewing our{" "}
          <Link href="/academics/scheduling">scheduling guide</Link>!
        </span>
      </p>
      <CourseListing />
    </>
  )
}
