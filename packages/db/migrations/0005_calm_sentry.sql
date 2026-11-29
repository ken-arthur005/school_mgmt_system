CREATE TABLE "devices" (
	"id" uuid PRIMARY KEY NOT NULL,
	"school_id" uuid NOT NULL,
	"created_by" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"archived_at" timestamp with time zone,
	"code" integer NOT NULL,
	"label" text NOT NULL,
	"last_user_id" uuid NOT NULL,
	"last_seen_at" timestamp with time zone DEFAULT now() NOT NULL,
	"signed_out_at" timestamp with time zone,
	"signed_out_by" uuid,
	CONSTRAINT "devices_code_positive" CHECK ("devices"."code" > 0),
	CONSTRAINT "devices_label_not_blank" CHECK (btrim("devices"."label") <> ''),
	CONSTRAINT "devices_signed_out_by_required" CHECK (("devices"."signed_out_at" IS NULL) = ("devices"."signed_out_by" IS NULL))
);
--> statement-breakpoint
ALTER TABLE "enrolments" ADD COLUMN "sync_txid" "xid8" DEFAULT pg_current_xact_id() NOT NULL;--> statement-breakpoint
ALTER TABLE "families" ADD COLUMN "sync_txid" "xid8" DEFAULT pg_current_xact_id() NOT NULL;--> statement-breakpoint
ALTER TABLE "guardians" ADD COLUMN "sync_txid" "xid8" DEFAULT pg_current_xact_id() NOT NULL;--> statement-breakpoint
ALTER TABLE "student_guardians" ADD COLUMN "sync_txid" "xid8" DEFAULT pg_current_xact_id() NOT NULL;--> statement-breakpoint
ALTER TABLE "student_medical_notes" ADD COLUMN "sync_txid" "xid8" DEFAULT pg_current_xact_id() NOT NULL;--> statement-breakpoint
ALTER TABLE "students" ADD COLUMN "sync_txid" "xid8" DEFAULT pg_current_xact_id() NOT NULL;--> statement-breakpoint
ALTER TABLE "academic_years" ADD COLUMN "sync_txid" "xid8" DEFAULT pg_current_xact_id() NOT NULL;--> statement-breakpoint
ALTER TABLE "classes" ADD COLUMN "sync_txid" "xid8" DEFAULT pg_current_xact_id() NOT NULL;--> statement-breakpoint
ALTER TABLE "levels" ADD COLUMN "sync_txid" "xid8" DEFAULT pg_current_xact_id() NOT NULL;--> statement-breakpoint
ALTER TABLE "devices" ADD CONSTRAINT "devices_school_id_schools_id_fk" FOREIGN KEY ("school_id") REFERENCES "public"."schools"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "devices" ADD CONSTRAINT "devices_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "devices" ADD CONSTRAINT "devices_last_user_id_users_id_fk" FOREIGN KEY ("last_user_id") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "devices" ADD CONSTRAINT "devices_signed_out_by_users_id_fk" FOREIGN KEY ("signed_out_by") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "devices_school_code_key" ON "devices" USING btree ("school_id","code");--> statement-breakpoint
CREATE INDEX "devices_last_user_id_idx" ON "devices" USING btree ("last_user_id");--> statement-breakpoint
CREATE INDEX "enrolments_sync_idx" ON "enrolments" USING btree ("sync_txid","id");--> statement-breakpoint
CREATE INDEX "families_sync_idx" ON "families" USING btree ("sync_txid","id");--> statement-breakpoint
CREATE INDEX "guardians_sync_idx" ON "guardians" USING btree ("sync_txid","id");--> statement-breakpoint
CREATE INDEX "student_guardians_sync_idx" ON "student_guardians" USING btree ("sync_txid","id");--> statement-breakpoint
CREATE INDEX "student_medical_notes_sync_idx" ON "student_medical_notes" USING btree ("sync_txid","id");--> statement-breakpoint
CREATE INDEX "students_sync_idx" ON "students" USING btree ("sync_txid","id");--> statement-breakpoint
CREATE INDEX "academic_years_sync_idx" ON "academic_years" USING btree ("sync_txid","id");--> statement-breakpoint
CREATE INDEX "classes_sync_idx" ON "classes" USING btree ("sync_txid","id");--> statement-breakpoint
CREATE INDEX "levels_sync_idx" ON "levels" USING btree ("sync_txid","id");