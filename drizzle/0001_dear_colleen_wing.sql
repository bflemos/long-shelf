ALTER TABLE "copies" ADD COLUMN "category" text DEFAULT 'game' NOT NULL;--> statement-breakpoint
ALTER TABLE "games" ADD COLUMN "category" text;