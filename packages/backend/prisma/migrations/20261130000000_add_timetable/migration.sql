-- CreateEnum
CREATE TYPE "TeachingType" AS ENUM ('LECTURE', 'PRACTICAL', 'SEMINAR', 'LABORATORY');

-- CreateEnum
CREATE TYPE "TimetableStatus" AS ENUM ('DRAFT', 'PUBLISHED', 'ARCHIVED');

-- CreateEnum
CREATE TYPE "SlotPreference" AS ENUM ('PREFERRED', 'UNDESIRABLE');

-- CreateEnum
CREATE TYPE "RescheduleScope" AS ENUM ('ONCE', 'SERIES');

-- CreateEnum
CREATE TYPE "RescheduleRequestStatus" AS ENUM ('PENDING', 'APPROVED', 'REJECTED');

-- AlterTable
ALTER TABLE "User" ADD COLUMN     "academicGroupId" TEXT,
ADD COLUMN     "academicSubgroupId" TEXT;

-- CreateTable
CREATE TABLE "AcademicGroup" (
    "id" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "degreeLevel" TEXT NOT NULL,
    "studyForm" TEXT NOT NULL,
    "entryYear" INTEGER NOT NULL,
    "academicYear" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "AcademicGroup_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AcademicSubgroup" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "academicGroupId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "AcademicSubgroup_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AcademicStream" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "AcademicStream_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CurriculumPlan" (
    "id" TEXT NOT NULL,
    "faculty" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "academicYear" TEXT NOT NULL,
    "semester" INTEGER NOT NULL,
    "studySemester" INTEGER,
    "isDraft" BOOLEAN NOT NULL DEFAULT true,
    "isArchived" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "CurriculumPlan_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "TeachingAssignment" (
    "id" TEXT NOT NULL,
    "curriculumPlanId" TEXT NOT NULL,
    "disciplineTitle" TEXT NOT NULL,
    "teachingType" "TeachingType" NOT NULL,
    "academicHours" INTEGER NOT NULL,
    "teacherId" TEXT,
    "groupId" TEXT,
    "subgroupId" TEXT,
    "streamId" TEXT,
    "isSaturdayOnly" BOOLEAN NOT NULL DEFAULT false,
    "hasLateSlotAuthorization" BOOLEAN NOT NULL DEFAULT false,
    "meetingUrl" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "deletedAt" TIMESTAMP(3),

    CONSTRAINT "TeachingAssignment_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SemesterCalendar" (
    "id" TEXT NOT NULL,
    "academicYear" TEXT NOT NULL,
    "semester" INTEGER NOT NULL,
    "startDate" DATE NOT NULL,
    "teachingWeeks" INTEGER NOT NULL,
    "excludedDates" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "makeupSaturdays" JSONB NOT NULL DEFAULT '[]',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "SemesterCalendar_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "TeacherSlotPreference" (
    "id" TEXT NOT NULL,
    "teacherId" TEXT NOT NULL,
    "semesterCalendarId" TEXT NOT NULL,
    "weekday" INTEGER NOT NULL,
    "pair" INTEGER NOT NULL,
    "preference" "SlotPreference" NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "TeacherSlotPreference_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "TimetableVersion" (
    "id" TEXT NOT NULL,
    "semesterCalendarId" TEXT NOT NULL,
    "status" "TimetableStatus" NOT NULL DEFAULT 'DRAFT',
    "candidateIndex" INTEGER,
    "generationId" TEXT,
    "automaticMakeupDays" JSONB NOT NULL DEFAULT '[]',
    "automaticMakeupDates" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "createdById" TEXT NOT NULL,
    "publishedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "TimetableVersion_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "TimetableEvent" (
    "id" TEXT NOT NULL,
    "timetableVersionId" TEXT NOT NULL,
    "teachingAssignmentId" TEXT NOT NULL,
    "stableKey" TEXT NOT NULL,
    "date" DATE NOT NULL,
    "pair" INTEGER NOT NULL,
    "pairSpan" INTEGER NOT NULL DEFAULT 1,
    "meetingUrlOverride" TEXT,
    "disciplineTitleSnapshot" TEXT,
    "teachingTypeSnapshot" "TeachingType",
    "teacherIdSnapshot" TEXT,
    "isCancelled" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "TimetableEvent_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "TimetableRescheduleRequest" (
    "id" TEXT NOT NULL,
    "requesterId" TEXT NOT NULL,
    "eventId" TEXT NOT NULL,
    "newDate" DATE NOT NULL,
    "newPair" INTEGER NOT NULL,
    "scope" "RescheduleScope" NOT NULL,
    "reason" VARCHAR(1000) NOT NULL,
    "status" "RescheduleRequestStatus" NOT NULL DEFAULT 'PENDING',
    "reviewerId" TEXT,
    "decisionExplanation" VARCHAR(1000),
    "decidedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "TimetableRescheduleRequest_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "TimetableRescheduleOccurrence" (
    "id" TEXT NOT NULL,
    "requestId" TEXT NOT NULL,
    "eventId" TEXT NOT NULL,
    "oldDate" DATE NOT NULL,
    "oldPair" INTEGER NOT NULL,
    "newDate" DATE NOT NULL,
    "newPair" INTEGER NOT NULL,
    "sourceContext" JSONB NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "TimetableRescheduleOccurrence_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "TimetableRescheduleAudit" (
    "id" TEXT NOT NULL,
    "actorId" TEXT NOT NULL,
    "requestId" TEXT,
    "eventId" TEXT NOT NULL,
    "reason" VARCHAR(1000) NOT NULL,
    "oldDate" DATE NOT NULL,
    "oldPair" INTEGER NOT NULL,
    "newDate" DATE NOT NULL,
    "newPair" INTEGER NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "TimetableRescheduleAudit_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "TeacherUnavailability" (
    "id" TEXT NOT NULL,
    "teacherId" TEXT NOT NULL,
    "date" DATE NOT NULL,
    "pair" INTEGER NOT NULL,
    "isConfirmed" BOOLEAN NOT NULL DEFAULT false,
    "reason" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "TeacherUnavailability_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CalendarSubscriptionToken" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "tokenHash" TEXT NOT NULL,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "lastAccessedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "CalendarSubscriptionToken_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "_AcademicGroupToAcademicStream" (
    "A" TEXT NOT NULL,
    "B" TEXT NOT NULL,

    CONSTRAINT "_AcademicGroupToAcademicStream_AB_pkey" PRIMARY KEY ("A","B")
);

-- CreateIndex
CREATE UNIQUE INDEX "AcademicGroup_code_key" ON "AcademicGroup"("code");

-- CreateIndex
CREATE INDEX "AcademicGroup_academicYear_idx" ON "AcademicGroup"("academicYear");

-- CreateIndex
CREATE UNIQUE INDEX "AcademicSubgroup_academicGroupId_name_key" ON "AcademicSubgroup"("academicGroupId", "name");

-- CreateIndex
CREATE INDEX "CurriculumPlan_academicYear_semester_idx" ON "CurriculumPlan"("academicYear", "semester");

-- CreateIndex
CREATE INDEX "TeachingAssignment_curriculumPlanId_deletedAt_idx" ON "TeachingAssignment"("curriculumPlanId", "deletedAt");

-- CreateIndex
CREATE INDEX "TeachingAssignment_teacherId_deletedAt_idx" ON "TeachingAssignment"("teacherId", "deletedAt");

-- CreateIndex
CREATE INDEX "TeachingAssignment_groupId_idx" ON "TeachingAssignment"("groupId");

-- CreateIndex
CREATE INDEX "TeachingAssignment_subgroupId_idx" ON "TeachingAssignment"("subgroupId");

-- CreateIndex
CREATE INDEX "TeachingAssignment_streamId_idx" ON "TeachingAssignment"("streamId");

-- CreateIndex
CREATE UNIQUE INDEX "SemesterCalendar_academicYear_semester_key" ON "SemesterCalendar"("academicYear", "semester");

-- CreateIndex
CREATE INDEX "TeacherSlotPreference_semesterCalendarId_idx" ON "TeacherSlotPreference"("semesterCalendarId");

-- CreateIndex
CREATE UNIQUE INDEX "TeacherSlotPreference_teacherId_semesterCalendarId_weekday__key" ON "TeacherSlotPreference"("teacherId", "semesterCalendarId", "weekday", "pair");

-- CreateIndex
CREATE INDEX "TimetableVersion_semesterCalendarId_idx" ON "TimetableVersion"("semesterCalendarId");

-- CreateIndex
CREATE INDEX "TimetableVersion_createdById_idx" ON "TimetableVersion"("createdById");

-- CreateIndex
CREATE INDEX "TimetableVersion_status_idx" ON "TimetableVersion"("status");

-- CreateIndex
CREATE INDEX "TimetableVersion_generationId_idx" ON "TimetableVersion"("generationId");

-- CreateIndex
CREATE INDEX "TimetableEvent_timetableVersionId_idx" ON "TimetableEvent"("timetableVersionId");

-- CreateIndex
CREATE INDEX "TimetableEvent_teachingAssignmentId_idx" ON "TimetableEvent"("teachingAssignmentId");

-- CreateIndex
CREATE INDEX "TimetableEvent_date_pair_idx" ON "TimetableEvent"("date", "pair");

-- CreateIndex
CREATE UNIQUE INDEX "TimetableEvent_timetableVersionId_stableKey_key" ON "TimetableEvent"("timetableVersionId", "stableKey");

-- CreateIndex
CREATE INDEX "TimetableEvent_teacherIdSnapshot_idx" ON "TimetableEvent"("teacherIdSnapshot");

-- CreateIndex
CREATE INDEX "TimetableRescheduleRequest_requesterId_createdAt_id_idx" ON "TimetableRescheduleRequest"("requesterId", "createdAt", "id");

-- CreateIndex
CREATE INDEX "TimetableRescheduleRequest_status_createdAt_id_idx" ON "TimetableRescheduleRequest"("status", "createdAt", "id");

-- CreateIndex
CREATE INDEX "TimetableRescheduleRequest_reviewerId_idx" ON "TimetableRescheduleRequest"("reviewerId");

-- CreateIndex
CREATE INDEX "TimetableRescheduleRequest_eventId_idx" ON "TimetableRescheduleRequest"("eventId");

-- CreateIndex
CREATE INDEX "TimetableRescheduleOccurrence_eventId_idx" ON "TimetableRescheduleOccurrence"("eventId");

-- CreateIndex
CREATE UNIQUE INDEX "TimetableRescheduleOccurrence_requestId_eventId_key" ON "TimetableRescheduleOccurrence"("requestId", "eventId");

-- CreateIndex
CREATE INDEX "TimetableRescheduleAudit_actorId_idx" ON "TimetableRescheduleAudit"("actorId");

-- CreateIndex
CREATE INDEX "TimetableRescheduleAudit_eventId_createdAt_idx" ON "TimetableRescheduleAudit"("eventId", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "TimetableRescheduleAudit_requestId_eventId_key" ON "TimetableRescheduleAudit"("requestId", "eventId");

-- CreateIndex
CREATE INDEX "TeacherUnavailability_date_pair_idx" ON "TeacherUnavailability"("date", "pair");

-- CreateIndex
CREATE UNIQUE INDEX "TeacherUnavailability_teacherId_date_pair_key" ON "TeacherUnavailability"("teacherId", "date", "pair");

-- CreateIndex
CREATE UNIQUE INDEX "CalendarSubscriptionToken_tokenHash_key" ON "CalendarSubscriptionToken"("tokenHash");

-- CreateIndex
CREATE INDEX "CalendarSubscriptionToken_userId_idx" ON "CalendarSubscriptionToken"("userId");

-- CreateIndex
CREATE INDEX "_AcademicGroupToAcademicStream_B_index" ON "_AcademicGroupToAcademicStream"("B");

-- CreateIndex
CREATE INDEX "User_academicGroupId_idx" ON "User"("academicGroupId");

-- CreateIndex
CREATE INDEX "User_academicSubgroupId_idx" ON "User"("academicSubgroupId");

-- AddForeignKey
ALTER TABLE "User" ADD CONSTRAINT "User_academicGroupId_fkey" FOREIGN KEY ("academicGroupId") REFERENCES "AcademicGroup"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "User" ADD CONSTRAINT "User_academicSubgroupId_fkey" FOREIGN KEY ("academicSubgroupId") REFERENCES "AcademicSubgroup"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AcademicSubgroup" ADD CONSTRAINT "AcademicSubgroup_academicGroupId_fkey" FOREIGN KEY ("academicGroupId") REFERENCES "AcademicGroup"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TeachingAssignment" ADD CONSTRAINT "TeachingAssignment_curriculumPlanId_fkey" FOREIGN KEY ("curriculumPlanId") REFERENCES "CurriculumPlan"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TeachingAssignment" ADD CONSTRAINT "TeachingAssignment_teacherId_fkey" FOREIGN KEY ("teacherId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TeachingAssignment" ADD CONSTRAINT "TeachingAssignment_groupId_fkey" FOREIGN KEY ("groupId") REFERENCES "AcademicGroup"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TeachingAssignment" ADD CONSTRAINT "TeachingAssignment_subgroupId_fkey" FOREIGN KEY ("subgroupId") REFERENCES "AcademicSubgroup"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TeachingAssignment" ADD CONSTRAINT "TeachingAssignment_streamId_fkey" FOREIGN KEY ("streamId") REFERENCES "AcademicStream"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TeacherSlotPreference" ADD CONSTRAINT "TeacherSlotPreference_teacherId_fkey" FOREIGN KEY ("teacherId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TeacherSlotPreference" ADD CONSTRAINT "TeacherSlotPreference_semesterCalendarId_fkey" FOREIGN KEY ("semesterCalendarId") REFERENCES "SemesterCalendar"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TimetableVersion" ADD CONSTRAINT "TimetableVersion_semesterCalendarId_fkey" FOREIGN KEY ("semesterCalendarId") REFERENCES "SemesterCalendar"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TimetableVersion" ADD CONSTRAINT "TimetableVersion_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TimetableEvent" ADD CONSTRAINT "TimetableEvent_timetableVersionId_fkey" FOREIGN KEY ("timetableVersionId") REFERENCES "TimetableVersion"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TimetableEvent" ADD CONSTRAINT "TimetableEvent_teachingAssignmentId_fkey" FOREIGN KEY ("teachingAssignmentId") REFERENCES "TeachingAssignment"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TimetableRescheduleRequest" ADD CONSTRAINT "TimetableRescheduleRequest_requesterId_fkey" FOREIGN KEY ("requesterId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TimetableRescheduleRequest" ADD CONSTRAINT "TimetableRescheduleRequest_reviewerId_fkey" FOREIGN KEY ("reviewerId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TimetableRescheduleRequest" ADD CONSTRAINT "TimetableRescheduleRequest_eventId_fkey" FOREIGN KEY ("eventId") REFERENCES "TimetableEvent"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TimetableRescheduleOccurrence" ADD CONSTRAINT "TimetableRescheduleOccurrence_requestId_fkey" FOREIGN KEY ("requestId") REFERENCES "TimetableRescheduleRequest"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TimetableRescheduleOccurrence" ADD CONSTRAINT "TimetableRescheduleOccurrence_eventId_fkey" FOREIGN KEY ("eventId") REFERENCES "TimetableEvent"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TimetableRescheduleAudit" ADD CONSTRAINT "TimetableRescheduleAudit_actorId_fkey" FOREIGN KEY ("actorId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TimetableRescheduleAudit" ADD CONSTRAINT "TimetableRescheduleAudit_requestId_fkey" FOREIGN KEY ("requestId") REFERENCES "TimetableRescheduleRequest"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TimetableRescheduleAudit" ADD CONSTRAINT "TimetableRescheduleAudit_eventId_fkey" FOREIGN KEY ("eventId") REFERENCES "TimetableEvent"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TeacherUnavailability" ADD CONSTRAINT "TeacherUnavailability_teacherId_fkey" FOREIGN KEY ("teacherId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CalendarSubscriptionToken" ADD CONSTRAINT "CalendarSubscriptionToken_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "_AcademicGroupToAcademicStream" ADD CONSTRAINT "_AcademicGroupToAcademicStream_A_fkey" FOREIGN KEY ("A") REFERENCES "AcademicGroup"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "_AcademicGroupToAcademicStream" ADD CONSTRAINT "_AcademicGroupToAcademicStream_B_fkey" FOREIGN KEY ("B") REFERENCES "AcademicStream"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddCheckConstraint
ALTER TABLE "CurriculumPlan" ADD CONSTRAINT "CurriculumPlan_studySemester_range" CHECK ("studySemester" IS NULL OR ("studySemester" >= 1 AND "studySemester" <= 8));

-- AddCheckConstraint
ALTER TABLE "TeacherSlotPreference" ADD CONSTRAINT "TeacherSlotPreference_weekday_range" CHECK ("weekday" >= 1 AND "weekday" <= 5);

-- AddCheckConstraint
ALTER TABLE "TeacherSlotPreference" ADD CONSTRAINT "TeacherSlotPreference_pair_range" CHECK ("pair" >= 1 AND "pair" <= 7);

-- AddCheckConstraint
ALTER TABLE "TimetableRescheduleRequest" ADD CONSTRAINT "TimetableRescheduleRequest_newPair_range" CHECK ("newPair" >= 1 AND "newPair" <= 7);

-- AddCheckConstraint
ALTER TABLE "TimetableRescheduleRequest" ADD CONSTRAINT "TimetableRescheduleRequest_reason_nonempty" CHECK (length(btrim("reason")) > 0);

-- AddCheckConstraint
ALTER TABLE "TimetableRescheduleOccurrence" ADD CONSTRAINT "TimetableRescheduleOccurrence_oldPair_range" CHECK ("oldPair" >= 1 AND "oldPair" <= 7);

-- AddCheckConstraint
ALTER TABLE "TimetableRescheduleOccurrence" ADD CONSTRAINT "TimetableRescheduleOccurrence_newPair_range" CHECK ("newPair" >= 1 AND "newPair" <= 7);

-- AddCheckConstraint
ALTER TABLE "TimetableRescheduleAudit" ADD CONSTRAINT "TimetableRescheduleAudit_oldPair_range" CHECK ("oldPair" >= 1 AND "oldPair" <= 7);

-- AddCheckConstraint
ALTER TABLE "TimetableRescheduleAudit" ADD CONSTRAINT "TimetableRescheduleAudit_newPair_range" CHECK ("newPair" >= 1 AND "newPair" <= 7);

-- AddCheckConstraint
ALTER TABLE "TimetableRescheduleAudit" ADD CONSTRAINT "TimetableRescheduleAudit_reason_nonempty" CHECK (length(btrim("reason")) > 0);

-- AddCheckConstraint
ALTER TABLE "TimetableEvent" ADD CONSTRAINT "TimetableEvent_pair_range" CHECK ("pair" >= 1 AND "pair" <= 7 AND "pairSpan" >= 1);

-- AddCheckConstraint
ALTER TABLE "TeacherUnavailability" ADD CONSTRAINT "TeacherUnavailability_pair_range" CHECK ("pair" >= 1 AND "pair" <= 7);

-- AddCheckConstraint
ALTER TABLE "SemesterCalendar" ADD CONSTRAINT "SemesterCalendar_teachingWeeks_positive" CHECK ("teachingWeeks" >= 1);
