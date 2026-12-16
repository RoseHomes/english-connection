"""Private, replayable learner activity and review history."""

from alembic import op

revision = "0003_learning_events"
down_revision = "0002_private_acl"
branch_labels = None
depends_on = None


def upgrade():
    op.execute("""
        CREATE TABLE english_connection.learning_event (
            user_id uuid NOT NULL,
            event_id uuid NOT NULL,
            cursor bigint GENERATED ALWAYS AS IDENTITY,
            event jsonb NOT NULL,
            PRIMARY KEY (user_id, event_id),
            CONSTRAINT learning_event_object CHECK (jsonb_typeof(event) = 'object')
        )
    """)
    op.execute("CREATE UNIQUE INDEX learning_event_cursor ON english_connection.learning_event (user_id, cursor)")
    op.execute("REVOKE ALL ON english_connection.learning_event FROM PUBLIC")
    op.execute("REVOKE ALL ON SEQUENCE english_connection.learning_event_cursor_seq FROM PUBLIC")
    op.execute("ALTER TABLE english_connection.learning_event ENABLE ROW LEVEL SECURITY")
    op.execute("ALTER TABLE english_connection.learning_event FORCE ROW LEVEL SECURITY")
    op.execute("""
        CREATE POLICY learning_event_owner ON english_connection.learning_event
            USING (user_id = nullif(current_setting('english_connection.user_id', true), '')::uuid)
            WITH CHECK (user_id = nullif(current_setting('english_connection.user_id', true), '')::uuid)
    """)
    op.execute("""
        DO $learning$
        DECLARE
            managed_role name;
        BEGIN
            IF to_regclass('auth.users') IS NOT NULL THEN
                ALTER TABLE english_connection.learning_event
                    ADD CONSTRAINT learning_event_user_fk FOREIGN KEY (user_id)
                    REFERENCES auth.users (id) ON DELETE CASCADE;
            END IF;
            FOR managed_role IN
                SELECT rolname FROM pg_roles
                WHERE rolname IN ('anon', 'authenticated', 'service_role', 'authenticator', 'ec_import')
            LOOP
                EXECUTE 'REVOKE ALL ON english_connection.learning_event FROM ' || quote_ident(managed_role);
                EXECUTE 'REVOKE ALL ON SEQUENCE english_connection.learning_event_cursor_seq FROM '
                    || quote_ident(managed_role);
            END LOOP;
            IF to_regrole('ec_runtime') IS NOT NULL THEN
                GRANT SELECT, INSERT ON english_connection.learning_event TO ec_runtime;
                GRANT USAGE ON SEQUENCE english_connection.learning_event_cursor_seq TO ec_runtime;
            END IF;
        END;
        $learning$
    """)


def downgrade():
    raise RuntimeError("Removing learner history requires a separately reviewed restoration plan")
