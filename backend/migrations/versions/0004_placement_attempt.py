"""Store private, server-graded placement attempts."""

from alembic import op

revision = "0004_placement_attempt"
down_revision = "0003_learning_events"
branch_labels = None
depends_on = None


def upgrade():
    op.execute("""
        CREATE TABLE english_connection.placement_attempt (
            id uuid PRIMARY KEY,
            user_id uuid,
            guest_id text,
            started_at timestamptz NOT NULL DEFAULT now(),
            finished_at timestamptz,
            bank_version integer NOT NULL,
            items jsonb NOT NULL,
            result jsonb,
            chosen_chapter varchar(100) REFERENCES english_connection.chapter (id),
            CONSTRAINT placement_one_owner CHECK (num_nonnulls(user_id, guest_id) = 1),
            CONSTRAINT placement_guest_id CHECK (guest_id ~ '^[0-9a-f]{64}$'),
            CONSTRAINT placement_items_array CHECK (jsonb_typeof(items) = 'array'),
            CONSTRAINT placement_result_complete CHECK ((result IS NULL) = (finished_at IS NULL))
        )
    """)
    op.execute("""
        CREATE INDEX placement_user_history ON english_connection.placement_attempt (user_id, started_at DESC, id)
            WHERE user_id IS NOT NULL;
        CREATE INDEX placement_guest_history ON english_connection.placement_attempt (guest_id, started_at DESC, id)
            WHERE guest_id IS NOT NULL;
        REVOKE ALL ON english_connection.placement_attempt FROM PUBLIC;
        ALTER TABLE english_connection.placement_attempt ENABLE ROW LEVEL SECURITY;
        ALTER TABLE english_connection.placement_attempt FORCE ROW LEVEL SECURITY;
        CREATE POLICY placement_owner ON english_connection.placement_attempt
            USING (
                user_id = nullif(current_setting('english_connection.user_id', true), '')::uuid
                OR guest_id = nullif(current_setting('english_connection.placement_guest', true), '')
            )
            WITH CHECK (
                user_id = nullif(current_setting('english_connection.user_id', true), '')::uuid
                OR guest_id = nullif(current_setting('english_connection.placement_guest', true), '')
            );
    """)
    op.execute("""
        DO $placement$
        DECLARE
            managed_role name;
        BEGIN
            IF to_regclass('auth.users') IS NOT NULL THEN
                ALTER TABLE english_connection.placement_attempt
                    ADD CONSTRAINT placement_user_fk FOREIGN KEY (user_id)
                    REFERENCES auth.users (id) ON DELETE CASCADE;
            END IF;
            FOR managed_role IN
                SELECT rolname FROM pg_roles
                WHERE rolname IN ('anon', 'authenticated', 'service_role', 'authenticator', 'ec_import')
            LOOP
                EXECUTE 'REVOKE ALL ON english_connection.placement_attempt FROM ' || quote_ident(managed_role);
            END LOOP;
            IF to_regrole('ec_runtime') IS NOT NULL THEN
                GRANT SELECT, INSERT ON english_connection.placement_attempt TO ec_runtime;
                GRANT UPDATE (user_id, guest_id, finished_at, items, result, chosen_chapter)
                    ON english_connection.placement_attempt TO ec_runtime;
            END IF;
        END;
        $placement$
    """)


def downgrade():
    raise RuntimeError("Removing placement history requires a separately reviewed restoration plan")
