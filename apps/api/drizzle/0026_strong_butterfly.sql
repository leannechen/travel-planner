ALTER TABLE "places" ADD COLUMN "language" text DEFAULT 'en' NOT NULL;--> statement-breakpoint
-- drizzle-kit cannot name the old primary key; "places_pkey" is Postgres's default name for it.
ALTER TABLE "places" DROP CONSTRAINT "places_pkey";--> statement-breakpoint
ALTER TABLE "places" ADD CONSTRAINT "places_id_language_pk" PRIMARY KEY("id","language");
