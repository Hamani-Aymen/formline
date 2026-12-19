-- CreateSchema
CREATE SCHEMA IF NOT EXISTS "public";

-- CreateEnum
CREATE TYPE "FormStatus" AS ENUM ('DRAFT', 'PUBLISHED');

-- CreateEnum
CREATE TYPE "FieldType" AS ENUM ('SHORT_TEXT', 'LONG_TEXT', 'EMAIL', 'NUMBER', 'MULTIPLE_CHOICE', 'CHECKBOXES', 'DROPDOWN', 'RATING', 'HEADING');

-- CreateTable
CREATE TABLE "User" (
    "id" UUID NOT NULL,
    "email" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "passwordHash" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "User_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Session" (
    "id" UUID NOT NULL,
    "userId" UUID NOT NULL,
    "tokenHash" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "lastSeenAt" TIMESTAMP(3) NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Session_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "FormSlug" (
    "id" UUID NOT NULL,
    "slug" TEXT NOT NULL,
    "reserved" BOOLEAN NOT NULL,

    CONSTRAINT "FormSlug_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Form" (
    "id" UUID NOT NULL,
    "userId" UUID NOT NULL,
    "formSlugId" UUID NOT NULL,
    "title" TEXT NOT NULL,
    "description" TEXT,
    "status" "FormStatus" NOT NULL,
    "thankYouMessage" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Form_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "FormField" (
    "id" UUID NOT NULL,
    "formId" UUID NOT NULL,
    "type" "FieldType" NOT NULL,
    "label" TEXT NOT NULL,
    "placeholder" TEXT,
    "required" BOOLEAN NOT NULL,
    "options" JSONB,
    "order" INTEGER NOT NULL,
    "seedKey" TEXT,

    CONSTRAINT "FormField_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Submission" (
    "id" UUID NOT NULL,
    "formId" UUID NOT NULL,
    "answers" JSONB NOT NULL,
    "fieldsSnapshot" JSONB NOT NULL,
    "submittedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "seedKey" TEXT,

    CONSTRAINT "Submission_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "User_email_key" ON "User"("email");

-- CreateIndex
CREATE UNIQUE INDEX "Session_tokenHash_key" ON "Session"("tokenHash");

-- CreateIndex
CREATE UNIQUE INDEX "FormSlug_slug_key" ON "FormSlug"("slug");

-- CreateIndex
CREATE UNIQUE INDEX "Form_formSlugId_key" ON "Form"("formSlugId");

-- CreateIndex
CREATE UNIQUE INDEX "FormField_formId_seedKey_key" ON "FormField"("formId", "seedKey");

-- CreateIndex
CREATE UNIQUE INDEX "Submission_formId_seedKey_key" ON "Submission"("formId", "seedKey");

-- AddForeignKey
ALTER TABLE "Session" ADD CONSTRAINT "Session_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Form" ADD CONSTRAINT "Form_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Form" ADD CONSTRAINT "Form_formSlugId_fkey" FOREIGN KEY ("formSlugId") REFERENCES "FormSlug"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FormField" ADD CONSTRAINT "FormField_formId_fkey" FOREIGN KEY ("formId") REFERENCES "Form"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Submission" ADD CONSTRAINT "Submission_formId_fkey" FOREIGN KEY ("formId") REFERENCES "Form"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- FormSlug reserved membership: canonical slugs are reserved; every other slug is unreserved.
ALTER TABLE "FormSlug" ADD CONSTRAINT "FormSlug_reserved_matches_canonical_slugs"
CHECK ("reserved" = ("slug" IN ('product-feedback-survey', 'beta-waitlist')));

-- FormSlug slug and reserved stay immutable after insert. Same-value writes succeed.
CREATE OR REPLACE FUNCTION formline_forbid_form_slug_mutation()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  IF NEW."slug" IS DISTINCT FROM OLD."slug" OR NEW."reserved" IS DISTINCT FROM OLD."reserved" THEN
    RAISE EXCEPTION 'FormSlug slug and reserved are immutable';
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER form_slug_immutable
BEFORE UPDATE ON "FormSlug"
FOR EACH ROW
EXECUTE FUNCTION formline_forbid_form_slug_mutation();

-- FormSlug rows are never deleted or truncated, including unlinked rows.
CREATE OR REPLACE FUNCTION formline_forbid_form_slug_removal()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  RAISE EXCEPTION 'FormSlug rows cannot be deleted or truncated';
END;
$$;

CREATE TRIGGER form_slug_no_delete
BEFORE DELETE ON "FormSlug"
FOR EACH ROW
EXECUTE FUNCTION formline_forbid_form_slug_removal();

CREATE TRIGGER form_slug_no_truncate
BEFORE TRUNCATE ON "FormSlug"
FOR EACH STATEMENT
EXECUTE FUNCTION formline_forbid_form_slug_removal();
