CREATE TABLE "custom_covers" (
	"game_id" text PRIMARY KEY NOT NULL,
	"url" text,
	"image" text,
	"mime" text,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "custom_covers_one" CHECK (num_nonnulls("custom_covers"."url", "custom_covers"."image") = 1)
);
--> statement-breakpoint
ALTER TABLE "custom_covers" ADD CONSTRAINT "custom_covers_game_id_games_id_fk" FOREIGN KEY ("game_id") REFERENCES "public"."games"("id") ON DELETE cascade ON UPDATE no action;