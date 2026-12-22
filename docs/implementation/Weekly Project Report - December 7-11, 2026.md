# PalmTechnIQ platform: weekly report

Dec 11, 2026 · Ignatius Emeka

**Project:** PalmTechnIQ v2
**Timeline:** 7–11 December 2026

## 1. Project Objective / Scope

Build and maintain PalmTechnIQ, the online learning platform for courses, programs and cohorts. Students enrol, learn and sit exams online. Tutors build courses, set and mark exams, and track their students' progress.

## 2. Current Phase

Strengthening the Exam Center from live use. A final exam due the next day arrived as a document the platform could not import, and the fixes this week came from that.

## 3. Features Worked On This Week

- **Exam paper format:** tutors can now write an exam the way a printed paper looks, with sections, topics, numbered questions, code or log snippets, and case studies shared by several questions, and import it in one step. A ready-made template can be downloaded from the import screen.
- **Exam display:** questions now appear under their section headings, options are lettered A to D, and code and logs keep their layout. On a computer a case study stays pinned beside its questions; on a phone it sits above them and can be folded away.
- **Question order:** questions drawn from a question bank now keep their order unless the tutor turns on shuffling, and a case study's questions always stay together.
- **Exam times and rescheduling:** tutors set exam times in the exam's own timezone (West Africa Time by default), whatever their computer is set to. A published exam can now be moved to a new time, and every student is emailed and notified in the app.
- **Monitoring notice:** before starting, students are told the exam is monitored, and a green "Monitored" light shows while they write it.

## 4. Completed Deliverables

**New**

- Exam paper import format and downloadable template for tutors
- Case studies shared by several questions, with a side-by-side view for students
- Rescheduling of published exams, with email and in-app notice to every student
- Timezone choice for exams, shown in every exam email
- "Monitored" notice and indicator for students

**Fixed**

- A tutor's 92-question Cybersecurity final exam, sent as a document, could not be imported. It was converted and imported the same day so the student could sit it as planned.
- Questions were shuffled even when the tutor had turned shuffling off.
- An exam set for 10:00 AM showed as 7:00 PM to the student, because the time was read in the timezone of the tutor's computer.
- A published exam's time could not be changed at all.

## 5. Work Currently in Progress

- The monitoring notice is finished and waiting to be released.

## 6. Remaining Tasks

- Release this week's work to the live platform, applying the database update first.
- Let tutors add and edit case studies by hand in a question bank. Today they only arrive through import.
- Include case studies when a question bank is exported.
- Show exam times in the exam's timezone on the tutor's exam list as well.
- Share the exam paper template with tutors so future exams arrive ready to import.

## 7. Blockers / Dependencies

- **Database update:** the new exam format needs this week's database update applied on the live platform before tutors can use it.
- **Decision on stronger proctoring:** seeing which websites students open during an exam (such as ChatGPT or Claude) is only possible with a browser extension students install, and still cannot catch a phone or second device. It was put on hold in favour of the monitoring notice. Should we build it?
- **Tutor's computer clock:** the computer used to schedule the affected exam appears to be set to a US timezone. It no longer affects exams, but it should be corrected.

## 8. Relevant Links

- Live platform: palmtechniq.com
