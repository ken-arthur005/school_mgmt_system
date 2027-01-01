CREATE TABLE "class_list_checks" (
	"id" uuid PRIMARY KEY NOT NULL,
	"school_id" uuid NOT NULL,
	"created_by" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"archived_at" timestamp with time zone,
	"sync_txid" "xid8" DEFAULT pg_current_xact_id() NOT NULL,
	"class_id" uuid NOT NULL,
	"result" text NOT NULL,
	"note" text,
	"students_fingerprint" text NOT NULL,
	CONSTRAINT "class_list_checks_result_valid" CHECK ("class_list_checks"."result" IN ('confirmed', 'problem')),
	CONSTRAINT "class_list_checks_problem_has_note" CHECK ("class_list_checks"."result" <> 'problem' OR btrim(coalesce("class_list_checks"."note", '')) <> '')
);
--> statement-breakpoint
CREATE TABLE "import_decisions" (
	"id" uuid PRIMARY KEY NOT NULL,
	"school_id" uuid NOT NULL,
	"created_by" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"archived_at" timestamp with time zone,
	"job_id" uuid NOT NULL,
	"kind" text NOT NULL,
	"key" text NOT NULL,
	"answer" text NOT NULL,
	CONSTRAINT "import_decisions_job_kind_key" UNIQUE("job_id","kind","key"),
	CONSTRAINT "import_decisions_kind_valid" CHECK ("import_decisions"."kind" IN ('student', 'guardian', 'family')),
	CONSTRAINT "import_decisions_answer_valid" CHECK ("import_decisions"."answer" IN ('same', 'separate'))
);
--> statement-breakpoint
CREATE TABLE "import_jobs" (
	"id" uuid PRIMARY KEY NOT NULL,
	"school_id" uuid NOT NULL,
	"created_by" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"archived_at" timestamp with time zone,
	"academic_year_id" uuid NOT NULL,
	"status" text DEFAULT 'draft' NOT NULL,
	"headings" jsonb NOT NULL,
	"column_matches" jsonb NOT NULL,
	"class_matches" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"class_id" uuid,
	"consent_confirmed_at" timestamp with time zone,
	"consent_confirmed_by" uuid,
	"finished_at" timestamp with time zone,
	CONSTRAINT "import_jobs_status_valid" CHECK ("import_jobs"."status" IN ('draft', 'imported', 'discarded')),
	CONSTRAINT "import_jobs_finished_at_set" CHECK (("import_jobs"."status" = 'draft') = ("import_jobs"."finished_at" IS NULL)),
	CONSTRAINT "import_jobs_consent_by_set" CHECK (("import_jobs"."consent_confirmed_at" IS NULL) = ("import_jobs"."consent_confirmed_by" IS NULL))
);
--> statement-breakpoint
CREATE TABLE "import_rows" (
	"id" uuid PRIMARY KEY NOT NULL,
	"school_id" uuid NOT NULL,
	"created_by" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"archived_at" timestamp with time zone,
	"job_id" uuid NOT NULL,
	"row_number" integer NOT NULL,
	"cells" jsonb,
	"left_out" boolean DEFAULT false NOT NULL,
	"outcome" text,
	"student_id" uuid,
	CONSTRAINT "import_rows_job_row_key" UNIQUE("job_id","row_number"),
	CONSTRAINT "import_rows_outcome_valid" CHECK ("import_rows"."outcome" IN ('added', 'existing', 'left_out'))
);
--> statement-breakpoint
ALTER TABLE "students" ALTER COLUMN "date_of_birth" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "students" ALTER COLUMN "admitted_on" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN "must_change_password" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "class_list_checks" ADD CONSTRAINT "class_list_checks_school_id_schools_id_fk" FOREIGN KEY ("school_id") REFERENCES "public"."schools"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "class_list_checks" ADD CONSTRAINT "class_list_checks_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "class_list_checks" ADD CONSTRAINT "class_list_checks_class_id_classes_id_fk" FOREIGN KEY ("class_id") REFERENCES "public"."classes"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "import_decisions" ADD CONSTRAINT "import_decisions_school_id_schools_id_fk" FOREIGN KEY ("school_id") REFERENCES "public"."schools"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "import_decisions" ADD CONSTRAINT "import_decisions_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "import_decisions" ADD CONSTRAINT "import_decisions_job_id_import_jobs_id_fk" FOREIGN KEY ("job_id") REFERENCES "public"."import_jobs"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "import_jobs" ADD CONSTRAINT "import_jobs_school_id_schools_id_fk" FOREIGN KEY ("school_id") REFERENCES "public"."schools"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "import_jobs" ADD CONSTRAINT "import_jobs_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "import_jobs" ADD CONSTRAINT "import_jobs_academic_year_id_academic_years_id_fk" FOREIGN KEY ("academic_year_id") REFERENCES "public"."academic_years"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "import_jobs" ADD CONSTRAINT "import_jobs_class_id_classes_id_fk" FOREIGN KEY ("class_id") REFERENCES "public"."classes"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "import_jobs" ADD CONSTRAINT "import_jobs_consent_confirmed_by_users_id_fk" FOREIGN KEY ("consent_confirmed_by") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "import_rows" ADD CONSTRAINT "import_rows_school_id_schools_id_fk" FOREIGN KEY ("school_id") REFERENCES "public"."schools"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "import_rows" ADD CONSTRAINT "import_rows_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "import_rows" ADD CONSTRAINT "import_rows_job_id_import_jobs_id_fk" FOREIGN KEY ("job_id") REFERENCES "public"."import_jobs"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "import_rows" ADD CONSTRAINT "import_rows_student_id_students_id_fk" FOREIGN KEY ("student_id") REFERENCES "public"."students"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "class_list_checks_sync_idx" ON "class_list_checks" USING btree ("sync_txid","id");--> statement-breakpoint
CREATE INDEX "class_list_checks_class_created_idx" ON "class_list_checks" USING btree ("class_id","created_at");--> statement-breakpoint
CREATE UNIQUE INDEX "import_jobs_one_draft_per_school" ON "import_jobs" USING btree ("school_id") WHERE "import_jobs"."status" = 'draft';--> statement-breakpoint
CREATE INDEX "import_jobs_academic_year_id_idx" ON "import_jobs" USING btree ("academic_year_id");--> statement-breakpoint
CREATE INDEX "import_rows_student_id_idx" ON "import_rows" USING btree ("student_id");