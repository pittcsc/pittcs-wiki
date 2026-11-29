---
title: "[Z2O] 4. Resumes & ATS"
order: 4
author: "PittCSC"
date: "2026-09-10"
---

> This is a part of a series of guides called Zero to Offer aimed to help you navigate the internship process. We recommend you start [here](/guides/zero-to-offer/)!

A good resume won't pass an interview for you, but it is what gets you into the room. Think of it as a marketing doc to land an interview, not an autobiography. Before you sink 50 hours into LeetCode, make sure your resume can actually survive an application portal and a quick human skim.

## Write for Humans First, ATS Second

When you submit an online application, recruiters only see a PDF. That PDF has to get past two filters:

1. **The ATS (Applicant Tracking System):** Software like Greenhouse, Workday, Rippling, Bullhorn, BambooHR, JazzHR, or Breezy parses your PDF, extracts text, and checks how well your experience matches the job description. If you use a multi-column Canva template, tables, or weird fonts, the parser can mangle your text before a human ever sees it.
2. **The 5-7 Second Human Skim:** If you pass the filter, a recruiter or hiring manager spends roughly **5-7 seconds** scanning your page to decide whether to move you forward. Content beats formatting every time, so your best work needs to jump out immediately.

## Templates, Formatting & Getting Reviewed

Stick to **1 page, 1 column, black and white, regular font, PDF only**: no photos, no tables, no intro paragraphs or personal statements, no weird bullet symbols, and never hide invisible white keyword text.

Pick one of these battle-tested templates and keep your formatting (location/date order, spacing, bullet style) consistent across the whole page:

- [Jake's Resume on Overleaf](https://www.overleaf.com/latex/templates/jakes-resume/syzfjbzwjncs) (tip: unindent bullet points in Jake's template if you need extra room)
- [Tianyi's Adapted Jake's Template](https://www.overleaf.com/read/zgwmnrnbttxr#2d4db2)
- [r/EngineeringResumes Templates](https://www.reddit.com/r/EngineeringResumes/wiki/resumetemplates/)
- [Sample Resume (Google Docs)](https://docs.google.com/document/d/1azvJt51U2CbpvyO0ZkICqYFDhzdfGxU_lsPQTGhsn94/edit?usp=sharing)

Fill the page with **no wasted whitespace**: if it looks sparse, add another strong project or expand your descriptions.

Before you mass-apply, get your resume reviewed by humans first. Post **both the PDF and a screenshot/image** in PittCSC Discord **`#resume-reviews`** so officers and upperclassmen can read it on mobile without downloading ten files. After you've had a few people review it, run it through **[VMock Pitt](https://www.vmock.com/pitt)** for an ATS-style check (Pitt only gives you **10 uses per year**, so don't burn them on your rough first draft). Also save your resume PDF on your phone so you can apply within hours when a posting drops.

## Write Bullets With the Google XYZ Formula

Weak bullets just list job duties (_"Worked with a team on backend APIs"_). Instead, follow the **[Google XYZ formula](https://www.notion.so/Google-X-Y-Z-Resume-Formula-16ed553489b24c078c5c1d2bfd60ca7a)**: **Accomplished `[X]` as measured by `[Y]` by doing `[Z]`**.

The trick is balancing technical depth with clarity. Don't pack in so much jargon that a non-technical recruiter gets lost, and don't oversimplify it so much that it sounds trivial:

- **Weak:** _"Helped build caching for a microservice at Prudential."_
- **Strong (XYZ):** _"Decreased database queries by 25% for one microservice by implementing caching using AWS Elasticache."_
- **Strong (XYZ):** _"Reduced website load times by 34% through restructuring code, implementing caching, and optimizing CDNs."_
- **Strong (XYZ):** _"Built secure input validation system for 300+ corporate clients, reducing security vulnerabilities by 25%."_

Lead with strong action verbs (**Built, Developed, Implemented, Optimized, Reduced, Increased, Led, Designed**) instead of passive openers (**Assisted, Helped, Worked with**, or **Collaborated** unless you quantify your exact part). Use real numbers for scale and impact (_"300+ users"_ instead of _"many users"_, plus team size, dataset size, latency, or cost savings). Where it reads naturally, include both abbreviations and full terms (like _"AI (artificial intelligence)"_ or _"ML (machine learning)"_) so keyword filters catch both.

## Section-by-Section Rules

Stick to the standard section order: **Header, Education, Experience, Projects, Skills**.

- **Header:** Put your first and last name at the top in a larger font, with `Phone | Email | github.com/username | linkedin.com/in/shortenedurl` on one clean line (use a personal email if you're graduating soon). **Always spell out your URLs** instead of hiding them behind `"GitHub"` or `"LinkedIn"` link text: if your resume gets printed or a portal strips hyperlinks, recruiters still need to see and type the link. [Shorten your LinkedIn URL](https://www.linkedin.com/help/linkedin/answer/a542685/manage-your-public-profile-url?lang=en) rather than shrinking your font.
- **Education:** List `University of Pittsburgh` with `BS Computer Science` (for dual majors write `BS Computer Science & Data Science` or `BS Computer Science, Data Science`; for dual degrees, list them as separate education entries), expected graduation date, and GPA in `X.XX/4.00` format if `>= 3.5`. For coursework, use **readable course names instead of course codes** (`"Calculus 3"` or `"Data Structures & Algorithms"`, not `"MATH0240"`), plus relevant org leadership (PittCSC, SteelHacks, etc.).
- **Experience:** List roles in reverse-chronological order with **3-4 bullets max** per role (present tense for current roles, past tense for finished ones), putting **company name first, then your title** underneath. Focus on technical wins, business impact, and progression. If you don't have tech experience yet, move **Projects above** non-tech jobs.
- **Projects:** Include personal, team, hackathon, and open-source projects, and **list the tech stack for each project**. Skip homework-looking class assignments and basic tutorial clones, **don't date projects** unless it helps you, and make sure you can explain every project on your page in depth.
- **Skills:** Group them cleanly into **Languages**, **Frameworks/Libraries**, and **Tools** (Git, Docker, AWS, etc.). **Separate `C` and `C++`** instead of writing `"C/C++"` (they're different languages). Leave off IDEs/editors, soft skills, obvious tools like Microsoft Word, `4/5` skill bars, and any technology you only touched once and can't defend in an interview.

Drop high school activities and awards as soon as you have college work (_"like a hot potato"_), don't write like a LinkedIn post, proofread everything, and never lie about metrics or tools. If you're applying to specialized tracks alongside general SWE (like Game Dev, PM, Security, or AI/ML), keep separate tailored versions ready instead of sending one generalist resume everywhere.

## Keep a Brag Sheet & Networking Rolodex

Updating your resume every fall is miserable if you forget what you shipped six months ago. Keep two simple running docs:

- **Brag Sheet:** Log metrics, shipped features, start/end dates, courses, and project details as they happen.
- **Networking Rolodex:** Track people you meet (name, where you met, what you talked about) so follow-ups feel natural and specific.

Also Google yourself once in a while to make sure your public LinkedIn, GitHub, and personal site match the dates and stories on your resume.

For a deeper dive on GPA strategy, cover letters, and a step-by-step beginner walkthrough, read **[Crafting Your Resume](/guides/career/resume)** and run the **[Resume Proofreading Checklist](/guides/career/resume-checklist)** before exporting.

_Next: [Behavioral Interviews](/guides/zero-to-offer/behavioral-interviews)_
