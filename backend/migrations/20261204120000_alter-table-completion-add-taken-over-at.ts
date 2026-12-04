import { Knex } from "knex"

export async function up(knex: Knex): Promise<void> {
  await knex.raw(`
    ALTER TABLE "completion"
      ADD COLUMN IF NOT EXISTS "taken_over_at" TIMESTAMP WITH TIME ZONE;
  `)
  await knex.raw(`
    COMMENT ON COLUMN "completion"."taken_over_at" IS 'When courses.mooc.fi takes over registering this completion from the registrars that pull it. Set by hand. NULL or in the future changes nothing. Once it has passed, the registrar pull (GET /completions/:slug and the organization completions query) leaves out the completion and the student''s other completions of the course, registrations of it are still accepted, and a completion on a course whose credit registration is delegated is shown as registered by courses.mooc.fi, which starts registering it three days later. On a course without delegation a taken-over completion cannot be registered.';
  `)
}

export async function down(knex: Knex): Promise<void> {
  await knex.raw(`
    ALTER TABLE "completion"
      DROP COLUMN IF EXISTS "taken_over_at";
  `)
}
